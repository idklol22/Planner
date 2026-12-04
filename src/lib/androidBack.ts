export type BackAction = "dismiss" | "self" | "minimize";

/** What the Android Back button should do: close the top overlay first, then
 *  leave the other person's view, and only then put the app in the background. */
export function backAction(state: { overlay: boolean; viewingOther: boolean }): BackAction {
  if (state.overlay) return "dismiss";
  return state.viewingOther ? "self" : "minimize";
}
