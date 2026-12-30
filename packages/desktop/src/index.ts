export type {
  DesktopAppSpec,
  DesktopPaneKind,
  DesktopPaneSpec,
  DesktopRpcPatch,
  DesktopRpcPatchKind,
  DesktopTarget,
  DesktopTransportSpec,
  DesktopValidationIssue,
  DockRegion,
  KeyChord,
  KeyChordScope,
  MenuBarItemSpec,
  PlanDesktopInput,
  SolvedPaneRect,
  SplitBranchSpec,
  SplitDirection,
  SplitLeafSpec,
  SplitNodeSpec,
  StatusBarSegmentSpec,
} from './types';

export {
  normalizeChord,
  planDesktopApp,
  solveSplitLayout,
  validateDesktopSpec,
} from './planner';

export { mapHarnessRpcEvent } from './rpc-bridge';

export { emitAlienTouchDesktop } from './touch-emitter';
