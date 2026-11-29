/**
 * SCORM 2004 support: the runtime API wrapper and the imsmanifest.
 *
 * Exposes exactly the same `window.__SCORM__` facade as scorm12.ts, so the
 * player is identical in both packages and knows nothing about which standard
 * it was exported for.
 *
 * What actually differs underneath:
 *   - the API lives at window.API_1484_11, and its methods drop the LMS prefix
 *   - completion and success are two independent fields, not one lesson_status
 *   - the authoritative score is cmi.score.scaled, on a -1..1 scale
 *   - times are ISO 8601 durations (PT1H30M5S), not CMITimespan
 *   - suspend_data gets 64000 characters instead of 4096
 *
 * Targets 2004 3rd Edition: it is the edition with the broadest real-world LMS
 * support, and nothing here needs 4th Edition.
 */

import type { CourseProject } from '../../shared/types.ts';
import { discoverJs, masteryPercent, safeId, trimSuspendJs, xmlEscape } from './scormShared.ts';

const SUSPEND_MAX = 64000;
const LOCATION_MAX = 1000;

export function scormApiJs2004(): string {
  return `(function(){
'use strict';

var api = null;
var initialized = false;
var terminated = false;
var SUSPEND_MAX = ${SUSPEND_MAX};
var LOCATION_MAX = ${LOCATION_MAX};
var interactionIndex = 0;
var sessionStart = Date.now();

${discoverJs('API_1484_11')}

${trimSuspendJs()}

function log(msg) { if (window.console && console.warn) console.warn('[SCORM 2004] ' + msg); }

function set(key, value) {
  if (!api || !initialized) return false;
  var ok = api.SetValue(key, String(value));
  if (ok !== 'true' && ok !== true) log('SetValue failed for ' + key + ': ' + api.GetLastError());
  return ok === 'true' || ok === true;
}

function get(key) {
  if (!api || !initialized) return '';
  var v = api.GetValue(key);
  return v === null || v === undefined ? '' : String(v);
}

window.__SCORM__ = {
  init: function () {
    sessionStart = Date.now();
    api = discover();
    if (!api) { log('No LMS API found — running unscored.'); return false; }
    var ok = api.Initialize('');
    initialized = (ok === 'true' || ok === true);
    if (!initialized) { log('Initialize failed: ' + api.GetLastError()); return false; }

    // 2004 splits 1.2's single lesson_status in two. Seeding completion only —
    // success stays 'unknown' until the course actually decides, because
    // asserting 'failed' up front makes a learner who has not yet answered
    // anything look like they failed in every report the LMS produces.
    var completion = get('cmi.completion_status');
    if (!completion || completion === 'unknown' || completion === 'not attempted') {
      set('cmi.completion_status', 'incomplete');
    }
    set('cmi.exit', 'suspend');
    return true;
  },

  getLocation: function () { return get('cmi.location'); },
  setLocation: function (id) { set('cmi.location', String(id).slice(0, LOCATION_MAX)); },

  getSuspend: function () {
    var raw = get('cmi.suspend_data');
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { log('Could not parse suspend_data'); return null; }
  },

  setSuspend: function (state) {
    set('cmi.suspend_data', trimSuspend(state, SUSPEND_MAX));
  },

  setScore: function (percent, isPassed) {
    var pct = Math.round(percent);
    // scaled is the field 2004 reporting is actually built on; raw/min/max are
    // written too because plenty of LMS report screens still read them.
    set('cmi.score.scaled', String(Math.max(-1, Math.min(1, pct / 100))));
    set('cmi.score.raw', String(pct));
    set('cmi.score.min', '0');
    set('cmi.score.max', '100');
  },

  complete: function (isGraded, isPassed) {
    set('cmi.completion_status', 'completed');
    // success_status is a claim about mastery, so it is only asserted where the
    // course actually scores the learner. Leaving it 'unknown' on an unscored
    // course is correct and is what stops an LMS reporting a pass rate for a
    // course that never tested anyone.
    if (isGraded) set('cmi.success_status', isPassed ? 'passed' : 'failed');
    set('cmi.progress_measure', '1');
    set('cmi.session_time', sessionTime());
    set('cmi.exit', 'normal');
  },

  recordInteraction: function (question, responseText, correct) {
    var n = interactionIndex++;
    var base = 'cmi.interactions.' + n + '.';
    set(base + 'id', String(question.id).slice(0, 4000));
    set(base + 'type', 'choice');
    // 2004 renamed both of these; writing the 1.2 spellings here is rejected.
    set(base + 'learner_response', String(responseText).slice(0, 250));
    set(base + 'result', correct ? 'correct' : 'incorrect');
    set(base + 'weighting', String(question.weight));
    set(base + 'timestamp', timestamp());
    set(base + 'description', String(question.prompt || '').slice(0, 250));
  },

  recordChoice: function (screenId, screenTitle, label) {
    var n = interactionIndex++;
    var base = 'cmi.interactions.' + n + '.';
    set(base + 'id', String(screenId).slice(0, 4000));
    set(base + 'type', 'choice');
    set(base + 'learner_response', String(label).slice(0, 250));
    set(base + 'result', 'neutral');
    set(base + 'timestamp', timestamp());
    set(base + 'description', String(screenTitle || '').slice(0, 250));
  },

  commit: function () { if (api && initialized) api.Commit(''); },

  terminate: function () {
    if (!api || !initialized || terminated) return;
    terminated = true;
    set('cmi.session_time', sessionTime());
    api.Commit('');
    api.Terminate('');
  }
};

function p2(n) { return (n < 10 ? '0' : '') + n; }

/** cmi.interactions.n.timestamp is an ISO 8601 date-time. */
function timestamp() {
  var d = new Date();
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) +
         'T' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
}

/**
 * cmi.session_time is an ISO 8601 duration — PT1H30M5.25S — not 1.2's
 * HHHH:MM:SS.SS. Sending the 1.2 format makes an LMS record zero time on task
 * for every learner, silently.
 */
function sessionTime() {
  var ms = Math.max(0, Date.now() - sessionStart);
  var total = Math.floor(ms / 1000);
  var hours = Math.floor(total / 3600);
  var minutes = Math.floor((total % 3600) / 60);
  var seconds = total % 60;
  var hundredths = Math.floor((ms % 1000) / 10);
  var out = 'PT';
  if (hours) out += hours + 'H';
  if (minutes) out += minutes + 'M';
  out += seconds + (hundredths ? '.' + p2(hundredths) : '') + 'S';
  return out;
}
})();
`;
}

/**
 * Build imsmanifest.xml for SCORM 2004 3rd Edition.
 *
 * One SCO, no sequencing rules. Multi-SCO packages with `imsss` flow control
 * are where 2004 packages most often break on real LMSs, and this course is a
 * single continuous experience whose navigation is internal to the SCO anyway.
 *
 * The one `imsss` element present is the primary objective's
 * minNormalizedMeasure — that is not a sequencing rule, it is the only place
 * 2004 lets a package declare its passing score, and without it the LMS has no
 * threshold to compare cmi.score.scaled against.
 *
 * schemaLocation is intentionally omitted: it must point at .xsd files shipped
 * inside the package, and referencing files that are not there makes strict
 * validators fail. Namespaces alone are what LMSs dispatch on.
 */
export function imsManifest2004(project: CourseProject, resourceFiles: string[]): string {
  const id = safeId(project.settings.identifier, 'COURSE');
  const title = xmlEscape(project.settings.title);
  const mastery = masteryPercent(project.settings.passingScore);
  // 2004 expresses the threshold on the same -1..1 scale as cmi.score.scaled.
  const scaled = (mastery / 100).toFixed(4);

  const files = resourceFiles.map((f) => `        <file href="${xmlEscape(f)}"/>`).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${xmlEscape(id)}-MANIFEST" version="1.0"
          xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
          xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
          xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
          xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 3rd Edition</schemaversion>
  </metadata>
  <organizations default="${xmlEscape(id)}-ORG">
    <organization identifier="${xmlEscape(id)}-ORG">
      <title>${title}</title>
      <item identifier="${xmlEscape(id)}-ITEM" identifierref="${xmlEscape(id)}-RES" isvisible="true">
        <title>${title}</title>
        <adlcp:completionThreshold completedByMeasure="false">1.0</adlcp:completionThreshold>
        <imsss:sequencing>
          <imsss:objectives>
            <imsss:primaryObjective objectiveID="${xmlEscape(id)}-OBJ" satisfiedByMeasure="true">
              <imsss:minNormalizedMeasure>${scaled}</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="${xmlEscape(id)}-RES" type="webcontent" adlcp:scormType="sco" href="index.html">
${files}
    </resource>
  </resources>
</manifest>
`;
}
