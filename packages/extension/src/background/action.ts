import { PRODUCT_NAME, type Result } from '@link-handoff/core';
import type { ConfigStore, SaveError } from '../storage/configStore.ts';
import type { HostStatus } from '../storage/hostStatus.ts';

export type IconState = 'on' | 'off';

export interface ActionAppearance {
  readonly icon: IconState;
  readonly badgeText: string;
  readonly badgeColor: string;
  readonly title: string;
}

/** The browser action (toolbar icon), as far as this extension uses it. */
export interface ActionPort {
  apply(appearance: ActionAppearance): Promise<void>;
}

export const BADGE_OFF = 'OFF';
export const BADGE_ERROR = '!';
const COLOR_OFF = '#6b7280';
const COLOR_ERROR = '#b91c1c';
const COLOR_NONE = '#2563eb';

/** What the toolbar icon shows for a given switch position and host status. */
export function actionAppearance(enabled: boolean, status: HostStatus): ActionAppearance {
  if (!enabled) {
    return {
      icon: 'off',
      badgeText: BADGE_OFF,
      badgeColor: COLOR_OFF,
      title: `${PRODUCT_NAME} is off. Click to turn it on.`,
    };
  }
  if (status.state === 'error') {
    const problem =
      status.error.code === 'HOST_NOT_FOUND'
        ? 'native host not installed'
        : `native host problem (${status.error.code})`;
    return {
      icon: 'on',
      badgeText: BADGE_ERROR,
      badgeColor: COLOR_ERROR,
      title:
        `${PRODUCT_NAME}: ${problem}. Links open in this browser. ` +
        'Open Options for setup instructions. Click to turn off.',
    };
  }
  return {
    icon: 'on',
    badgeText: '',
    badgeColor: COLOR_NONE,
    title: `${PRODUCT_NAME} is on. Click to turn it off.`,
  };
}

/** Toggles the extension from the toolbar icon and keeps the icon up to date. */
export class ActionController {
  readonly #store: ConfigStore;
  readonly #readStatus: () => Promise<HostStatus>;
  readonly #port: ActionPort;

  constructor(store: ConfigStore, readStatus: () => Promise<HostStatus>, port: ActionPort) {
    this.#store = store;
    this.#readStatus = readStatus;
    this.#port = port;
  }

  /** Flips the global switch; the icon follows through `refresh` on the storage change. */
  async toggle(): Promise<Result<void, SaveError>> {
    const { config } = await this.#store.load();
    return this.#store.save({ ...config, enabled: !config.enabled });
  }

  async refresh(): Promise<ActionAppearance> {
    const [{ config }, status] = await Promise.all([this.#store.load(), this.#readStatus()]);
    const appearance = actionAppearance(config.enabled, status);
    await this.#port.apply(appearance);
    return appearance;
  }
}
