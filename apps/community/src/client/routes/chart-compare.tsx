import { redirect } from "react-router";
import { localizeHref } from "@/paraglide/runtime.js";
import { requireUser } from "../lib/require-user";
import type { Route } from "./+types/chart-compare";

export async function loader({ context, url, params }: Route.LoaderArgs) {
  await requireUser(context, url);
  return redirect(localizeHref(`/me/charts/${encodeURIComponent(params.id)}`));
}

export default function ChartCompareRedirect() { return null; }
