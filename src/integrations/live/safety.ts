import { isLive, setState } from "@/store/store";
import { callApi } from "../api";

let pausePending = false;
/** A visible paused/resumed state is only set after an authenticated server response. */
export async function requestLivePause(paused: boolean): Promise<void> {
  if (!isLive() || pausePending) throw new Error("pause_unavailable");
  pausePending = true;
  try {
    const response = await callApi("guardian/pause", { paused });
    if (response.paused !== paused) throw new Error("pause_unconfirmed");
    setState({ paused });
  } finally {
    pausePending = false;
  }
}
