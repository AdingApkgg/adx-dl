import { NotFoundView } from "@/app/not-found-view";
import { getDeploymentLocale } from "@/lib/i18n";

// Boundary for notFound() inside the unprefixed tree (e.g. chart detail).
export default function NotFound() {
  const deploymentLocale = getDeploymentLocale();
  return <NotFoundView locale={deploymentLocale ?? undefined} deriveLocaleFromPath={deploymentLocale === null} />;
}
