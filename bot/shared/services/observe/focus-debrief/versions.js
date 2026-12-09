'use strict';
/**
 * Queue #444 (bd-edo026) — the targeted debrief designs, by version. The teacher's `sd_focus` entry names one ("debrief":
 * "v1"); unknown is v1 (focus-config DEBRIEF_VERSIONS). A new design: a new prompt file and one line here.
 */
const v1 = { id: 'sd_focus_debrief_v1', prompt: require('./prompt.v1') };

const VERSIONS = { v1 };
const versionFor = (name) => VERSIONS[name] || VERSIONS.v1;

module.exports = { VERSIONS, versionFor };
