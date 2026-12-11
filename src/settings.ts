/**
 * The few things set outside config.ts, as Cloudflare secrets, because they
 * are private: the watcher's exact spot (optional) and a data-service token
 * (optional). Set one with:   npx wrangler secret put HOME_LATITUDE
 *
 * (Kept out of index.ts because a Worker's entry file may export only its handlers.)
 */
import { DEFAULT_VIEW, type ViewConfig } from "./view.ts";

export const VERSION = "1.1.0";

export interface Env {
  /** Optional secrets: the watcher's own position, used instead of the one in config.ts. */
  HOME_LATITUDE?: string;
  HOME_LONGITUDE?: string;
  /** Optional secret: a personal Open Waters token. Not needed for a box of sea this small. */
  OPENWATERS_TOKEN?: string;
}

const number = (text: string | undefined, fallback: number, low: number, high: number): number => {
  const n = text === undefined || text.trim() === "" ? NaN : Number(text);
  return Number.isFinite(n) && n >= low && n <= high ? n : fallback;
};

/** The view from config.ts, with the position replaced by the secret one if both secrets are set. */
export function viewFrom(env: Env): ViewConfig {
  const own = env.HOME_LATITUDE !== undefined && env.HOME_LONGITUDE !== undefined;
  return {
    ...DEFAULT_VIEW,
    latitude: own ? number(env.HOME_LATITUDE, DEFAULT_VIEW.latitude, -90, 90) : DEFAULT_VIEW.latitude,
    longitude: own ? number(env.HOME_LONGITUDE, DEFAULT_VIEW.longitude, -180, 180) : DEFAULT_VIEW.longitude,
  };
}
