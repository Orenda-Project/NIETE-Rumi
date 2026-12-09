'use strict';
/**
 * Queue #444 (bd-edo026) — the focused report designs, by version. The teacher's `sd_focus` entry names one ("report":
 * "v1"); an unknown name is v1 (focus-config). A new design is a new pair of files and one line here, plus its name in
 * focus-config REPORT_VERSIONS: nothing existing is edited.
 */
const v1 = { id: 'sd_focus_report_v1', prompt: require('./prompt.v1'), template: require('./template.v1') };

const VERSIONS = { v1 };

const versionFor = (name) => VERSIONS[name] || VERSIONS.v1;

module.exports = { VERSIONS, versionFor };
