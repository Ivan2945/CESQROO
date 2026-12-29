// Public surface of the scoring engine.
export * from "./types";
export { scoreClass, timeAllowed } from "./formats";
export { sectionPoints, classPoints, sumPoints, basePoints } from "./points";
export { parseFaultShorthand, hasFallMarker, jumpFaults } from "./faults";
export {
  buildStartList,
  classFormatFromSetup,
  paramsForSection,
  defaultFormatForHeight,
  formatHasSecondRound,
  formatHasSecondStatus,
  formatHasSession,
  type EntryForScoring,
  type StartListItem,
  type FormatKind,
} from "./portal";
