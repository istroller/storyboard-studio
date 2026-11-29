/**
 * SCORM 1.2 support: the runtime API wrapper and the imsmanifest.
 *
 * SCORM 1.2 rather than 2004 because it is the version essentially every LMS
 * still accepts. Notable constraints handled here:
 *   - cmi.suspend_data is capped at 4096 characters
 *   - cmi.core.lesson_location is capped at 255
 *   - cmi.interactions are write-only; they cannot be read back
 *   - score.raw is reported on a 0-100 scale
 */

import type { CourseProject } from '../../shared/types.ts';
import { discoverJs, masteryPercent, safeId, trimSuspendJs, xmlEscape } from './scormShared.ts';

export function scormApiJs(): string {
  return `(function(){
'use strict';

var api = null;
var initialized = false;
var terminated = false;
var SUSPEND_MAX = 4096;
var LOCATION_MAX = 255;
var interactionIndex = 0;
var sessionStart = Date.now();

${discoverJs('API')}

${trimSuspendJs()}

function log(msg) { if (window.console && console.warn) console.warn('[SCORM] ' + msg); }

function set(key, value) {
  if (!api || !initialized) return false;
  var ok = api.LMSSetValue(key, String(value));
  if (ok !== 'true' && ok !== true) log('SetValue failed for ' + key + ': ' + api.LMSGetLastError());
  return ok === 'true' || ok === true;
}

function get(key) {
  if (!api || !initialized) return '';
  var v = api.LMSGetValue(key);
  return v === null || v === undefined ? '' : String(v);
}

window.__SCORM__ = {
  init: function () {
    sessionStart = Date.now();
    api = discover();
    if (!api) { log('No LMS API found — running unscored.'); return false; }
    var ok = api.LMSInitialize('');
    initialized = (ok === 'true' || ok === true);
    if (!initialized) { log('LMSInitialize failed: ' + api.LMSGetLastError()); return false; }
    var status = get('cmi.core.lesson_status');
    if (!status || status === 'not attempted' || status === '') {
      set('cmi.core.lesson_status', 'incomplete');
    }
    set('cmi.core.exit', 'suspend');
    return true;
  },

  getLocation: function () { return get('cmi.core.lesson_location'); },
  setLocation: function (id) { set('cmi.core.lesson_location', String(id).slice(0, LOCATION_MAX)); },

  getSuspend: function () {
    var raw = get('cmi.suspend_data');
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { log('Could not parse suspend_data'); return null; }
  },

  setSuspend: function (state) {
    set('cmi.suspend_data', trimSuspend(state, SUSPEND_MAX));
  },

  setScore: function (percent, isPassed) {
    set('cmi.core.score.min', '0');
    set('cmi.core.score.max', '100');
    set('cmi.core.score.raw', String(Math.round(percent)));
  },

  complete: function (isGraded, isPassed) {
    // passed/failed asserts mastery, so it is only correct where the course
    // actually scores the learner. Everything else reports completed.
    set('cmi.core.lesson_status', isGraded ? (isPassed ? 'passed' : 'failed') : 'completed');
    set('cmi.core.session_time', sessionTime());
    set('cmi.core.exit', '');
  },

  recordInteraction: function (question, responseText, correct) {
    var n = interactionIndex++;
    var base = 'cmi.interactions.' + n + '.';
    set(base + 'id', String(question.id).slice(0, 255));
    set(base + 'type', 'choice');
    set(base + 'student_response', String(responseText).slice(0, 255));
    set(base + 'result', correct ? 'correct' : 'wrong');
    set(base + 'weighting', String(question.weight));
    set(base + 'time', timestamp());
  },

  recordChoice: function (screenId, screenTitle, label) {
    var n = interactionIndex++;
    var base = 'cmi.interactions.' + n + '.';
    set(base + 'id', String(screenId).slice(0, 255));
    set(base + 'type', 'choice');
    set(base + 'student_response', String(label).slice(0, 255));
    set(base + 'result', 'neutral');
    set(base + 'time', timestamp());
  },

  commit: function () { if (api && initialized) api.LMSCommit(''); },

  terminate: function () {
    if (!api || !initialized || terminated) return;
    terminated = true;
    set('cmi.core.session_time', sessionTime());
    api.LMSCommit('');
    api.LMSFinish('');
  }
};

function p2(n) { return (n < 10 ? '0' : '') + n; }

/** cmi.core.*.time is CMITime: HH:MM:SS. */
function timestamp() {
  var d = new Date();
  return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
}

/**
 * cmi.core.session_time is CMITimespan: HHHH:MM:SS.SS. Without it an LMS
 * reports zero time on task for every learner.
 */
function sessionTime() {
  var ms = Date.now() - sessionStart;
  var totalSeconds = Math.floor(ms / 1000);
  var hours = Math.floor(totalSeconds / 3600);
  var minutes = Math.floor((totalSeconds % 3600) / 60);
  var seconds = totalSeconds % 60;
  var hundredths = Math.floor((ms % 1000) / 10);
  return p2(hours) + ':' + p2(minutes) + ':' + p2(seconds) + '.' + p2(hundredths);
}
})();
`;
}

/**
 * Build imsmanifest.xml.
 *
 * schemaLocation is intentionally omitted: it must point at .xsd files shipped
 * inside the package, and referencing files that are not there makes strict
 * validators fail. Namespaces alone are what LMSs actually dispatch on.
 */
export function imsManifest(project: CourseProject, resourceFiles: string[]): string {
  const id = safeId(project.settings.identifier, 'COURSE');
  const title = xmlEscape(project.settings.title);
  const mastery = masteryPercent(project.settings.passingScore);

  const files = resourceFiles
    .map((f) => `        <file href="${xmlEscape(f)}"/>`)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${xmlEscape(id)}-MANIFEST" version="1.2"
          xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="${xmlEscape(id)}-ORG">
    <organization identifier="${xmlEscape(id)}-ORG">
      <title>${title}</title>
      <item identifier="${xmlEscape(id)}-ITEM" identifierref="${xmlEscape(id)}-RES" isvisible="true">
        <title>${title}</title>
        <adlcp:masteryscore>${mastery}</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="${xmlEscape(id)}-RES" type="webcontent" adlcp:scormtype="sco" href="index.html">
${files}
    </resource>
  </resources>
</manifest>
`;
}
