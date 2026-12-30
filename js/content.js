// アプリに内蔵する教材（いまは無し。問題はすべて data/ から読む）。scheduler.js・catalog.js が参照する形だけを保つ
export const FILE_VERSION = '0.1.18';
export const SUBJECTS = [], UNITS = [], CARDS = [], PROBLEMS = [];
export const cardById = {}, problemById = {}, unitById = {}, subjectById = {};
export function problemsFor(cardId) { return PROBLEMS.filter(p => p.cards.includes(cardId)); }
export function unitOf(p) { return cardById[p.cards[0]].unit; }
export function subjectOf(p) { return unitById[unitOf(p)].subject; }
