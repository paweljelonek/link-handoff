import {
  createTeamsSource,
  type Config,
  type FileLinkBehavior,
  type SourceRule,
} from '@link-handoff/core';
import {
  chromeNativeSend,
  chromeStorageArea,
  timeoutScheduler,
} from '../background/adapters/chrome.ts';
import { NativeHostClient } from '../background/nativeHostClient.ts';
import { ConfigStore } from '../storage/configStore.ts';
import { HostStatusStore, readHostStatus } from '../storage/hostStatus.ts';
import {
  describeHostStatus,
  describeLoadProblem,
  describePing,
  describeSaveError,
  formatHostList,
  installSteps,
  parseHostList,
  sourceIdFromName,
  toBrowserOs,
  type StatusMessage,
} from './model.ts';

// Page glue only: rendering and reading the form. Logic lives in model.ts and the stores.

const store = new ConfigStore(chromeStorageArea(chrome.storage.sync));
const sessionArea = chromeStorageArea(chrome.storage.session);
const hostStatus = new HostStatusStore(sessionArea, Date.now);
const client = new NativeHostClient(
  chromeNativeSend(chrome.runtime),
  () => crypto.randomUUID(),
  timeoutScheduler,
);

/** Visible lines of a host list text area. */
const HOST_LIST_ROWS = 6;

/** Sources being edited; rendered into #sources and read back on save. */
let sources: SourceRule[] = [];

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) {
    throw new Error(`Missing element #${id}`);
  }
  return found;
}

function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function showStatus(target: HTMLElement, message: StatusMessage): void {
  target.textContent = message.text;
  target.dataset['tone'] = message.tone;
}

function textField(label: string, value: string, name: string): HTMLLabelElement {
  return create('label', { className: 'field' }, [
    label,
    create('textarea', { name, rows: HOST_LIST_ROWS, spellcheck: false, value }),
  ]);
}

function renderSources(): void {
  const container = element('sources', HTMLDivElement);
  container.replaceChildren(
    ...sources.map((source, index) => {
      const enabled = create('input', {
        type: 'checkbox',
        name: 'enabled',
        checked: source.enabled,
      });
      const removeButton = create('button', { type: 'button' }, [
        source.builtIn ? 'Restore defaults' : 'Remove',
      ]);
      removeButton.addEventListener('click', () => {
        sources = readSources();
        if (source.builtIn) {
          sources[index] = { ...createTeamsSource(), enabled: sources[index]?.enabled ?? true };
        } else {
          sources.splice(index, 1);
        }
        renderSources();
      });
      const card = create('div', { className: 'source' }, [
        create('div', { className: 'source-header' }, [
          create('input', {
            type: 'text',
            name: 'name',
            value: source.name,
            ariaLabel: 'Source name',
          }),
          create('label', { className: 'check' }, [enabled, ' Enabled']),
          removeButton,
        ]),
        textField(
          'Source hosts (tabs of these sites)',
          formatHostList(source.matchHosts),
          'matchHosts',
        ),
        textField(
          'Hosts kept in this browser',
          formatHostList(source.internalHosts),
          'internalHosts',
        ),
      ]);
      card.dataset['index'] = String(index);
      return card;
    }),
  );
}

function fieldValue(card: Element, name: string): string {
  const field = card.querySelector(`[name="${name}"]`);
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
    ? field.value
    : '';
}

function readSources(): SourceRule[] {
  const cards = [...element('sources', HTMLDivElement).querySelectorAll('.source')];
  return cards.flatMap((card) => {
    const original = sources[Number(card.getAttribute('data-index'))];
    if (original === undefined) {
      return [];
    }
    const enabled = card.querySelector('[name="enabled"]');
    return [
      {
        ...original,
        name: fieldValue(card, 'name'),
        enabled: enabled instanceof HTMLInputElement && enabled.checked,
        matchHosts: parseHostList(fieldValue(card, 'matchHosts')),
        internalHosts: parseHostList(fieldValue(card, 'internalHosts')),
      },
    ];
  });
}

function renderConfig(config: Config): void {
  element('enabled', HTMLInputElement).checked = config.enabled;
  element('debugLogging', HTMLInputElement).checked = config.debugLogging;
  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="fileLinks"]')) {
    radio.checked = radio.value === config.fileLinks;
  }
  element('globalExceptions', HTMLTextAreaElement).value = formatHostList(config.globalExceptions);
  sources = [...config.sources];
  renderSources();
}

function readConfig(base: Config): Config {
  const fileLinks =
    document.querySelector<HTMLInputElement>('input[name="fileLinks"]:checked')?.value ??
    base.fileLinks;
  return {
    ...base,
    enabled: element('enabled', HTMLInputElement).checked,
    debugLogging: element('debugLogging', HTMLInputElement).checked,
    fileLinks:
      fileLinks === 'stay-in-browser'
        ? 'stay-in-browser'
        : ('default-browser' satisfies FileLinkBehavior),
    globalExceptions: parseHostList(element('globalExceptions', HTMLTextAreaElement).value),
    sources: readSources(),
  };
}

async function refreshHostStatus(): Promise<void> {
  const status = readHostStatus(await sessionArea.getAll());
  showStatus(element('host-status', HTMLParagraphElement), describeHostStatus(status));
  element('install-help', HTMLDetailsElement).open = status.state === 'error';
}

async function start(): Promise<void> {
  const { config, problem } = await store.load();
  const loadProblem = element('load-problem', HTMLParagraphElement);
  loadProblem.hidden = problem === null;
  loadProblem.textContent = problem === null ? '' : describeLoadProblem(problem);
  renderConfig(config);

  const { os } = await chrome.runtime.getPlatformInfo();
  element('install-steps', HTMLOListElement).replaceChildren(
    ...installSteps(toBrowserOs(os)).map((step) => create('li', {}, [step])),
  );
  await refreshHostStatus();

  element('test-connection', HTMLButtonElement).addEventListener('click', () => {
    void (async () => {
      const result = await client.ping();
      await (result.ok ? hostStatus.reportSuccess() : hostStatus.reportFailure(result.error));
      showStatus(element('host-status', HTMLParagraphElement), describePing(result));
    })();
  });

  element('add-source', HTMLButtonElement).addEventListener('click', () => {
    const input = element('new-source-name', HTMLInputElement);
    const name = input.value.trim();
    if (name === '') {
      input.focus();
      return;
    }
    sources = readSources();
    const id = sourceIdFromName(name, new Set(sources.map((source) => source.id)));
    sources.push({ id, name, enabled: true, builtIn: false, matchHosts: [], internalHosts: [] });
    input.value = '';
    renderSources();
  });

  element('settings', HTMLFormElement).addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const next = readConfig(config);
      const result = await store.save(next);
      const output = element('save-result', HTMLDivElement);
      if (result.ok) {
        output.dataset['tone'] = 'ok';
        output.replaceChildren('Saved.');
        loadProblem.hidden = true;
      } else {
        output.dataset['tone'] = 'error';
        output.replaceChildren(
          create(
            'ul',
            {},
            describeSaveError(result.error, next).map((line) => create('li', {}, [line])),
          ),
        );
      }
    })();
  });

  chrome.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName === 'session') {
      void refreshHostStatus();
    }
  });
}

void start();
