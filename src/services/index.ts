import type { Services } from "./contracts";
import { demoServices } from "./demo";

/**
 * The one place where the adapter set is chosen.
 * Replace `demoServices` with production adapters when the backend exists.
 */
export const services: Services = demoServices;
export const SERVICE_MODE = "demonstration" as const;
export type { Services, Result } from "./contracts";
