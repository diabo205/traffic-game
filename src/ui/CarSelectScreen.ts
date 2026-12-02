import type { InputManager } from '../input/InputManager';
import type { GarageProjection } from '../render/GarageScene';
import { PLAYER_VEHICLES, VEHICLE_COST, VEHICLE_SHOWCASE } from '../sim/PlayerCar';
import type { PlayerVehicle } from '../sim/types';
import {
  cosmeticCost,
  defaultVehicleBuild,
  deriveShowcaseMeta,
  HORN_CATALOG,
  LIVERY_CATALOG,
  MAX_UPGRADE_TIER,
  maxIntegrityForBuild,
  PAINT_CATALOG,
  UNDERGLOW_CATALOG,
  UPGRADE_TRACKS,
  upgradeCost,
} from '../sim/upgrades';
import type { UpgradeTrack, VehicleBuild } from '../sim/upgrades';
import type { CosmeticSlot, GarageStore } from './GarageStore';

export type GarageMode = 'hub' | 'upgrades' | 'customize';
type StyleCategory = 'paint' | 'livery' | 'underglow' | 'horn';

const STYLE_SEEN_KEY = 'kt3d.styleSeen.v1';
const STYLE_SEEN_PAINTS_KEY = 'kt3d.styleSeenPaints.v1';

const TRACK_LABELS: Readonly<Record<UpgradeTrack, { title: string; effect: string }>> = {
  engine: { title: 'ENGINE / TURBO', effect: '+8% ACCEL & +4.5% TOP SPD' },
  nitrous: { title: 'NITROUS OXIDE', effect: '+11% BOOST & FASTER RECHARGE' },
  handling: { title: 'SUSPENSION & TYRES', effect: '+6% CORNER GRIP & DRIFT TUNE' },
  armor: { title: 'CHASSIS ARMOR', effect: '+15 MAX HP & 11% IMPACT RES' },
};

export interface GarageActionHandlers {
  onBuyUpgrade?: (vehicle: PlayerVehicle, track: UpgradeTrack) => void;
  onHandlingBias?: (vehicle: PlayerVehicle, bias: number) => void;
  onSelectCosmetic?: (vehicle: PlayerVehicle, slot: CosmeticSlot, id: string) => void;
  onPreviewHorn?: (vehicle: PlayerVehicle, hornId: string) => void;
  onModeChange?: (mode: GarageMode) => void;
  onOrbitCamera?: (deltaYaw: number, deltaPitch: number) => void;
}

export class CarSelectScreen {
  readonly root: HTMLDivElement;
  private selectedIndex = 0;
  private vehicles: readonly PlayerVehicle[] = PLAYER_VEHICLES;
  private bank = 0;
  private store: GarageStore | null = null;
  private mode: GarageMode = 'hub';
  private activeCategory: StyleCategory = 'paint';
  private adjacentVehicle: PlayerVehicle = PLAYER_VEHICLES[1];
  private onSelectCb: (vehicle: PlayerVehicle) => void = () => {};
  private onChangeCb: (vehicle: PlayerVehicle, adjacent: PlayerVehicle) => void = () => {};
  private onBackCb: () => void = () => {};
  private actions: GarageActionHandlers = {};

  // Studio pointer-drag layer & hints
  private dragLayerEl: HTMLDivElement;
  private studioHeaderEl: HTMLDivElement;
  private studioVehTitleEl: HTMLSpanElement;
  private studioBankValEl: HTMLElement;
  private studioCustomValEl: HTMLElement;
  private rotateHintEl: HTMLDivElement;
  private rotateTextEl: HTMLSpanElement;

  // Read-only left spec panel (preserved selectors for e2e-car-select.mjs)
  private panelEl: HTMLDivElement;
  private brandEl: HTMLDivElement;
  private modelEl: HTMLDivElement;
  private perfRatingEl: HTMLSpanElement;
  private bankValEl: HTMLSpanElement;
  private buildBadgeEl: HTMLSpanElement;
  private statRows: Record<'power' | 'highSpeed' | 'acceleration' | 'nitrous', { fill: HTMLDivElement; val: HTMLSpanElement }>;
  private handlingDot: HTMLDivElement;
  private customSegs: NodeListOf<HTMLDivElement>;
  private customValEl: HTMLSpanElement;

  // Upgrades tray elements
  private upgradesTrayEl: HTMLDivElement;
  private upgradesBankValEl: HTMLElement;
  private upgRows: Record<UpgradeTrack, { pips: NodeListOf<HTMLSpanElement>; buyBtn: HTMLButtonElement; btnCost: HTMLSpanElement }>;
  private biasSlider: HTMLInputElement;
  private biasValEl: HTMLSpanElement;
  private biasHintEl: HTMLDivElement;

  // Dedicated studio customize tray & accessible category tabs
  private studioTrayEl: HTMLDivElement;
  private catTabButtons: Record<StyleCategory, HTMLButtonElement>;
  private catTabPanels: Record<StyleCategory, HTMLDivElement>;
  private paintBtns = new Map<string, HTMLButtonElement>();
  private liveryBtns = new Map<string, HTMLButtonElement>();
  private glowBtns = new Map<string, HTMLButtonElement>();
  private hornBtns = new Map<string, HTMLButtonElement>();
  private styleSeen = false;
  private seenAffordablePaints = new Set<string>();

  // Shared non-inert live region
  private statusLiveEl: HTMLDivElement;

  // Floating 3D-projected tag & adjacent car badge
  private tagAnchorEl: HTMLDivElement;
  private tagNameEl: HTMLDivElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private adjBadgeBtn: HTMLButtonElement;

  // Bottom bar: Back button + 3-tile Hub Dock
  private dockEl: HTMLDivElement;
  private goBtn: HTMLButtonElement;
  private dockUpgradesBtn: HTMLButtonElement;
  private dockUpgradesSubEl: HTMLSpanElement;
  private dockCustomizeBtn: HTMLButtonElement;
  private dockSwatchRingEl: HTMLSpanElement;
  private dockCueEl: HTMLSpanElement;
  private dockNewBadgeEl: HTMLSpanElement;
  private dockKeyEls: NodeListOf<HTMLSpanElement>;
  private customizeKeyCapEl: HTMLSpanElement;
  private backBtn: HTMLButtonElement;
  private backTextEl: HTMLSpanElement;

  // Drag tracking
  private dragPointerId: number | null = null;
  private dragLastX = 0;
  private dragLastY = 0;
  private dragMoved = 0;

  constructor(parent: HTMLElement, private readonly input: InputManager) {
    this.root = document.createElement('div');
    this.root.className = 'screen car-select hidden';
    this.root.dataset.mode = 'hub';

    const upgMarkup = UPGRADE_TRACKS.map((track) => {
      const meta = TRACK_LABELS[track];
      return `
        <div class="upg-row" data-track="${track}">
          <div class="upg-meta">
            <div class="upg-top">
              <span class="upg-name">${meta.title}</span>
              <span class="upg-pips" aria-hidden="true">
                <span class="upg-pip"></span><span class="upg-pip"></span><span class="upg-pip"></span>
              </span>
            </div>
            <div class="upg-effect">${meta.effect}</div>
          </div>
          <button type="button" class="upg-buy-btn" data-track="${track}">
            <span class="upg-btn-cost">RS 180</span>
          </button>
        </div>`;
    }).join('');

    const paintMarkup = PAINT_CATALOG.map((p) => {
      const hex = `#${p.hex.toString(16).padStart(6, '0')}`;
      return `<button type="button" class="paint-swatch" data-slot="paint" data-id="${p.id}" aria-pressed="false" title="${p.label}">
        <span class="swatch-fill" style="background:${hex}" aria-hidden="true">
          <span class="swatch-on">ON</span>
        </span>
        <span class="swatch-meta">
          <span class="swatch-name">${p.label}</span>
          <span class="swatch-tag">${p.cost === 0 ? 'STOCK' : `RS ${p.cost}`}</span>
        </span>
      </button>`;
    }).join('');

    const liveryMarkup = LIVERY_CATALOG.map((l) => {
      return `<button type="button" class="style-chip" data-slot="livery" data-id="${l.id}" aria-pressed="false">
        <span class="chip-name">${l.label}</span>
        <span class="chip-cost">${l.cost === 0 ? 'FREE' : `RS ${l.cost}`}</span>
      </button>`;
    }).join('');

    const glowMarkup = UNDERGLOW_CATALOG.map((g) => {
      const hex = g.hex === 0 ? 'transparent' : `#${g.hex.toString(16).padStart(6, '0')}`;
      return `<button type="button" class="glow-swatch" data-slot="underglow" data-id="${g.id}" aria-pressed="false" title="${g.label}">
        <span class="swatch-chip ${g.hex === 0 ? 'is-off' : ''}" style="--chip-col:${hex}" aria-hidden="true"></span>
        <span class="glow-meta">
          <span class="glow-name">${g.label}</span>
          <span class="swatch-tag">${g.cost === 0 ? 'OFF' : `RS ${g.cost}`}</span>
        </span>
      </button>`;
    }).join('');

    const hornMarkup = HORN_CATALOG.map((h) => {
      return `<div class="horn-row">
        <button type="button" class="horn-preview-btn" data-horn="${h.id}" aria-label="Preview ${h.label}"><span aria-hidden="true">🔊</span></button>
        <button type="button" class="style-chip horn-equip-btn" data-slot="horn" data-id="${h.id}" aria-pressed="false">
          <span class="chip-name">${h.label}</span>
          <span class="chip-cost">${h.cost === 0 ? 'FREE' : `RS ${h.cost}`}</span>
        </button>
      </div>`;
    }).join('');

    this.root.innerHTML = `
      <div class="studio-drag-layer" aria-hidden="true"></div>

      <div class="studio-header" inert>
        <div class="studio-title-row">
          <span class="studio-veh-title">SUZUKI Alto 660cc</span>
          <span class="studio-sep" aria-hidden="true">·</span>
          <span class="studio-mode-tag">CUSTOMIZE LOOK</span>
        </div>
        <div class="studio-meta-row">
          <span class="studio-bank-pill">BANK <strong class="studio-bank-val">RS 0</strong></span>
          <span class="studio-custom-pill">STYLE <strong class="studio-custom-val">5/10</strong></span>
        </div>
      </div>

      <div class="studio-rotate-hint" aria-hidden="true">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4.5 11.5C4.5 9.2 7.8 7.5 12 7.5s7.5 1.7 7.5 4-3.3 4-7.5 4c-2.2 0-4.2-.5-5.6-1.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M8.5 12.2L6.2 14.3l2.6 1.7M15.5 5.4l2.2 2.1-2.5 1.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span class="studio-rotate-text">DRAG TO ROTATE</span>
      </div>

      <div class="car-panel">
        <div class="car-panel-head">
          <div class="car-identity">
            <div class="car-brand">SUZUKI</div>
            <div class="car-model">Alto 660cc</div>
          </div>
          <div class="car-rating-wrap">
            <svg class="car-rating-icon" viewBox="0 0 24 14" aria-hidden="true">
              <path d="M2 10 L4 5 L9 3 L16 3 L20 6 L22 10 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
              <circle cx="6.5" cy="10.5" r="2" fill="currentColor"/>
              <circle cx="17.5" cy="10.5" r="2" fill="currentColor"/>
            </svg>
            <span class="car-perf-rating">118</span>
          </div>
        </div>

        <div class="car-bank-row">
          <span class="car-build-badge">STOCK · 100 HP</span>
          <span class="car-bank-pill">BANK <strong class="car-bank-val">RS 0</strong></span>
        </div>

        <div class="car-stats">
          <div class="car-stat" data-stat="power">
            <div class="car-stat-label">POWER</div>
            <div class="car-stat-row">
              <div class="car-stat-track"><div class="car-stat-fill"></div></div>
              <span class="car-stat-val">2.8</span>
            </div>
          </div>
          <div class="car-stat" data-stat="highSpeed">
            <div class="car-stat-label">HIGH SPEED</div>
            <div class="car-stat-row">
              <div class="car-stat-track"><div class="car-stat-fill"></div></div>
              <span class="car-stat-val">4.2</span>
            </div>
          </div>
          <div class="car-stat" data-stat="acceleration">
            <div class="car-stat-label">ACCELERATION</div>
            <div class="car-stat-row">
              <div class="car-stat-track"><div class="car-stat-fill"></div></div>
              <span class="car-stat-val">4.5</span>
            </div>
          </div>
          <div class="car-stat" data-stat="nitrous">
            <div class="car-stat-label">NITROUS</div>
            <div class="car-stat-row">
              <div class="car-stat-track"><div class="car-stat-fill"></div></div>
              <span class="car-stat-val">5.0</span>
            </div>
          </div>
        </div>

        <div class="handling-section">
          <div class="handling-diamond" aria-label="Handling profile">
            <span class="hd-lbl hd-top">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 2h6M8 2v12M5 5l6 2M5 9l6 2M5 14h6" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>
              OFF-ROAD
            </span>
            <span class="hd-lbl hd-left">
              RACE
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2v12M3 3h9l-2 3 2 3H3" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>
            </span>
            <span class="hd-lbl hd-right">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 12c3-5 6-7 10-8M5 13c2-3 5-5 8-5" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>
              DRIFT
            </span>
            <span class="hd-lbl hd-bottom">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M2.5 7.5h11M8 8v6M5.5 11.5l2.5-3.5 2.5 3.5" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>
              ROAD
            </span>
            <div class="hd-grid">
              <div class="hd-ring hd-ring-1"></div>
              <div class="hd-ring hd-ring-2"></div>
              <div class="hd-ring hd-ring-3"></div>
              <div class="hd-axis hd-axis-x"></div>
              <div class="hd-axis hd-axis-y"></div>
              <div class="handling-dot"></div>
            </div>
          </div>
        </div>

        <div class="custom-section">
          <div class="custom-title">CUSTOMIZATION RATING</div>
          <div class="custom-row">
            <div class="custom-rating">
              <div class="seg"></div><div class="seg"></div><div class="seg"></div><div class="seg"></div><div class="seg"></div>
              <div class="seg"></div><div class="seg"></div><div class="seg"></div><div class="seg"></div><div class="seg"></div>
            </div>
            <span class="custom-rating-val">5/10</span>
          </div>
        </div>
      </div>

      <div class="car-tag-anchor">
        <div class="car-tag-name">Suzuki Alto 660</div>
        <div class="car-tag-controls">
          <button type="button" class="car-arrow prev" aria-label="Previous vehicle">◀</button>
          <div class="car-gear-badge" aria-hidden="true">
            <svg class="car-gear-cog" viewBox="0 0 40 40">
              <path d="M20 3 L23 7 L28 5.5 L29.5 10 L34.5 11 L33.5 16 L37.5 19 L34.5 23 L36.5 27.5 L31.5 29.5 L31 34.5 L26 34 L23 38 L19 35 L14.5 37.5 L12.5 32.5 L7.5 32.5 L8 27.5 L3.5 25 L6 20.5 L3 16 L7.5 13.5 L7 8.5 L12 8.5 L14.5 4 L19 6.5 Z" fill="#ffffff"/>
              <circle cx="20" cy="20.5" r="11.5" fill="#2bd9ec"/>
              <path d="M12.5 22 L14 17.5 L17 16 H23 L26 17.5 L27.5 22 Z" fill="#ffffff"/>
              <circle cx="15.5" cy="23" r="1.7" fill="#ffffff"/>
              <circle cx="24.5" cy="23" r="1.7" fill="#ffffff"/>
            </svg>
          </div>
          <button type="button" class="car-arrow next" aria-label="Next vehicle">▶</button>
        </div>
      </div>

      <button type="button" class="car-adj-badge" aria-label="Switch to adjacent vehicle">
        <svg viewBox="0 0 24 14" aria-hidden="true">
          <path d="M2 10 L4 5 L9 3 L16 3 L20 6 L22 10 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
          <circle cx="6.5" cy="10.5" r="2" fill="currentColor"/>
          <circle cx="17.5" cy="10.5" r="2" fill="currentColor"/>
        </svg>
      </button>

      <div class="car-status-live" aria-live="polite"></div>

      <div class="garage-upgrades-tray" inert>
        <div class="tray-head">
          <span class="tray-title">PERFORMANCE UPGRADES</span>
          <span class="tray-bank">BANK <strong class="upgrades-bank-val">RS 0</strong></span>
        </div>
        <div class="upg-list">${upgMarkup}</div>
        <div class="bias-box">
          <div class="bias-head">
            <label class="bias-label" for="handling-bias-slider">HANDLING BIAS</label>
            <span class="bias-val">BALANCED</span>
          </div>
          <input
            type="range"
            id="handling-bias-slider"
            class="bias-slider"
            min="-1"
            max="1"
            step="0.1"
            value="0"
            aria-describedby="handling-bias-hint"
          />
          <div class="bias-ends" aria-hidden="true"><span>RACE</span><span>CENTER</span><span>DRIFT</span></div>
          <div id="handling-bias-hint" class="bias-hint">Install Suspension Tier 1 to unlock tuning</div>
        </div>
      </div>

      <div class="studio-tray" inert>
        <div class="studio-cat-tablist" role="tablist" focusgroup="tablist nomemory" aria-label="Customization categories">
          <button type="button" role="tab" id="studio-cat-paint" class="studio-cat-tab" data-cat="paint" aria-selected="true" focusgroupstart>BODY PAINT</button>
          <button type="button" role="tab" id="studio-cat-livery" class="studio-cat-tab" data-cat="livery" aria-selected="false" tabindex="-1">LIVERY WRAP</button>
          <button type="button" role="tab" id="studio-cat-underglow" class="studio-cat-tab" data-cat="underglow" aria-selected="false" tabindex="-1">NEON UNDERGLOW</button>
          <button type="button" role="tab" id="studio-cat-horn" class="studio-cat-tab" data-cat="horn" aria-selected="false" tabindex="-1">HORN &amp; SOUND</button>
        </div>

        <div class="studio-cat-panels">
          <div role="tabpanel" class="studio-cat-panel" data-cat-panel="paint" aria-labelledby="studio-cat-paint" tabindex="0">
            <div class="swatch-grid paint-grid">${paintMarkup}</div>
          </div>
          <div role="tabpanel" class="studio-cat-panel" data-cat-panel="livery" aria-labelledby="studio-cat-livery" hidden="until-found">
            <div class="chip-grid">${liveryMarkup}</div>
          </div>
          <div role="tabpanel" class="studio-cat-panel" data-cat-panel="underglow" aria-labelledby="studio-cat-underglow" hidden="until-found">
            <div class="swatch-grid glow-grid">${glowMarkup}</div>
          </div>
          <div role="tabpanel" class="studio-cat-panel" data-cat-panel="horn" aria-labelledby="studio-cat-horn" hidden="until-found">
            <div class="horn-list">${hornMarkup}</div>
          </div>
        </div>
      </div>

      <div class="car-actions">
        <button type="button" class="car-select-back">
          <span class="key-cap">ESC</span>
          <span class="back-text">BACK</span>
        </button>

        <div class="garage-dock">
          <button type="button" class="car-select-go dock-tile dock-primary">
            <span class="dock-icons" aria-hidden="true">
              <svg class="dock-svg" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/>
                <circle cx="12" cy="12" r="2.2" fill="currentColor"/>
                <path d="M4.2 10.5h15.6M12 14.2v6.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              </svg>
              <svg class="dock-svg dock-svg-play" viewBox="0 0 18 18">
                <path d="M4 2.5L15 9 4 15.5Z" fill="currentColor"/>
              </svg>
            </span>
            <span class="dock-label-row">
              <span class="key-cap">✕</span>
              <span class="go-text">DRIVE / SELECT</span>
            </span>
          </button>

          <button type="button" id="garage-dock-upgrades" class="dock-tile dock-upgrades">
            <span class="dock-icons" aria-hidden="true">
              <svg class="dock-svg" viewBox="0 0 24 24">
                <path d="M14.7 6.3a4.2 4.2 0 0 0-5.4 5.4L4.2 16.8a1.5 1.5 0 0 0 2.1 2.1l5.1-5.1a4.2 4.2 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1 2.3-2.3z" fill="currentColor"/>
              </svg>
              <span class="dock-sub upgrades-sub">STOCK</span>
            </span>
            <span class="dock-label-row">
              <span class="key-cap dock-key">U</span>
              <span>UPGRADES</span>
            </span>
          </button>

          <button type="button" id="garage-dock-customize" class="dock-tile dock-customize">
            <span class="dock-icons" aria-hidden="true">
              <svg class="dock-svg" viewBox="0 0 24 24">
                <path d="M12 3a9 9 0 0 0 0 18c1.5 0 2.5-1 2.5-2.2 0-.7-.3-1.2-.7-1.6-.4-.4-.6-.8-.6-1.3 0-.8.7-1.4 1.6-1.4h2.1A4.7 4.7 0 0 0 21 9.8C21 5.9 17 3 12 3z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
                <circle cx="8" cy="9.5" r="1.3" fill="currentColor"/>
                <circle cx="12" cy="7.5" r="1.3" fill="currentColor"/>
                <circle cx="16" cy="9.5" r="1.3" fill="currentColor"/>
              </svg>
              <span class="dock-swatch-ring"></span>
            </span>
            <span class="dock-cue" hidden aria-hidden="true"></span>
            <span class="dock-label-row">
              <span class="key-cap dock-key customize-key-cap">C</span>
              <span>CUSTOMIZE LOOK</span>
              <span class="dock-new-badge" hidden>NEW</span>
            </span>
          </button>
        </div>
      </div>
    `;

    parent.appendChild(this.root);

    this.dragLayerEl = this.root.querySelector('.studio-drag-layer')!;
    this.studioHeaderEl = this.root.querySelector('.studio-header')!;
    this.studioVehTitleEl = this.root.querySelector('.studio-veh-title')!;
    this.studioBankValEl = this.root.querySelector('.studio-bank-val')!;
    this.studioCustomValEl = this.root.querySelector('.studio-custom-val')!;
    this.rotateHintEl = this.root.querySelector('.studio-rotate-hint')!;
    this.rotateTextEl = this.root.querySelector('.studio-rotate-text')!;

    this.panelEl = this.root.querySelector('.car-panel')!;
    this.brandEl = this.root.querySelector('.car-brand')!;
    this.modelEl = this.root.querySelector('.car-model')!;
    this.perfRatingEl = this.root.querySelector('.car-perf-rating')!;
    this.bankValEl = this.root.querySelector('.car-bank-val')!;
    this.buildBadgeEl = this.root.querySelector('.car-build-badge')!;
    this.statusLiveEl = this.root.querySelector('.car-status-live')!;

    const getStat = (name: string) => {
      const row = this.root.querySelector(`.car-stat[data-stat="${name}"]`)!;
      return {
        fill: row.querySelector<HTMLDivElement>('.car-stat-fill')!,
        val: row.querySelector<HTMLSpanElement>('.car-stat-val')!,
      };
    };
    this.statRows = {
      power: getStat('power'),
      highSpeed: getStat('highSpeed'),
      acceleration: getStat('acceleration'),
      nitrous: getStat('nitrous'),
    };
    this.handlingDot = this.root.querySelector('.handling-dot')!;
    this.customSegs = this.root.querySelectorAll('.custom-rating .seg');
    this.customValEl = this.root.querySelector('.custom-rating-val')!;

    this.upgradesTrayEl = this.root.querySelector('.garage-upgrades-tray')!;
    this.upgradesBankValEl = this.root.querySelector('.upgrades-bank-val')!;
    const getUpg = (track: UpgradeTrack) => {
      const row = this.root.querySelector(`.upg-row[data-track="${track}"]`)!;
      const buyBtn = row.querySelector<HTMLButtonElement>('.upg-buy-btn')!;
      return {
        pips: row.querySelectorAll<HTMLSpanElement>('.upg-pip'),
        buyBtn,
        btnCost: buyBtn.querySelector<HTMLSpanElement>('.upg-btn-cost')!,
      };
    };
    this.upgRows = {
      engine: getUpg('engine'),
      nitrous: getUpg('nitrous'),
      handling: getUpg('handling'),
      armor: getUpg('armor'),
    };
    this.biasSlider = this.root.querySelector('#handling-bias-slider')!;
    this.biasValEl = this.root.querySelector('.bias-val')!;
    this.biasHintEl = this.root.querySelector('#handling-bias-hint')!;

    this.studioTrayEl = this.root.querySelector('.studio-tray')!;
    this.catTabButtons = {
      paint: this.root.querySelector('#studio-cat-paint')!,
      livery: this.root.querySelector('#studio-cat-livery')!,
      underglow: this.root.querySelector('#studio-cat-underglow')!,
      horn: this.root.querySelector('#studio-cat-horn')!,
    };
    this.catTabPanels = {
      paint: this.root.querySelector('[data-cat-panel="paint"]')!,
      livery: this.root.querySelector('[data-cat-panel="livery"]')!,
      underglow: this.root.querySelector('[data-cat-panel="underglow"]')!,
      horn: this.root.querySelector('[data-cat-panel="horn"]')!,
    };

    this.root.querySelectorAll<HTMLButtonElement>('[data-slot="paint"]').forEach((b) => {
      this.paintBtns.set(b.dataset.id!, b);
      b.addEventListener('click', () => this.actions.onSelectCosmetic?.(this.getCurrentVehicle(), 'paint', b.dataset.id!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-slot="livery"]').forEach((b) => {
      this.liveryBtns.set(b.dataset.id!, b);
      b.addEventListener('click', () => this.actions.onSelectCosmetic?.(this.getCurrentVehicle(), 'livery', b.dataset.id!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-slot="underglow"]').forEach((b) => {
      this.glowBtns.set(b.dataset.id!, b);
      b.addEventListener('click', () => this.actions.onSelectCosmetic?.(this.getCurrentVehicle(), 'underglow', b.dataset.id!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-slot="horn"]').forEach((b) => {
      this.hornBtns.set(b.dataset.id!, b);
      b.addEventListener('click', () => this.actions.onSelectCosmetic?.(this.getCurrentVehicle(), 'horn', b.dataset.id!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('.horn-preview-btn').forEach((b) => {
      b.addEventListener('click', () => this.actions.onPreviewHorn?.(this.getCurrentVehicle(), b.dataset.horn!));
    });

    for (const track of UPGRADE_TRACKS) {
      this.upgRows[track].buyBtn.addEventListener('click', () => {
        this.actions.onBuyUpgrade?.(this.getCurrentVehicle(), track);
      });
    }

    this.biasSlider.addEventListener('input', () => {
      const v = Number(this.biasSlider.value);
      this.syncSliderCustomProps(v);
      this.actions.onHandlingBias?.(this.getCurrentVehicle(), v);
    });

    // Accessible studio category tablist interaction
    const catOrder: readonly StyleCategory[] = ['paint', 'livery', 'underglow', 'horn'];
    const catTablist = this.root.querySelector('.studio-cat-tablist')!;
    catTablist.addEventListener('keydown', (ev) => {
      const e = ev as KeyboardEvent;
      const curIdx = catOrder.indexOf(this.activeCategory);
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % catOrder.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + catOrder.length) % catOrder.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = catOrder.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        this.setStyleCategory(catOrder[nextIdx], true);
      }
    });
    for (const catKey of catOrder) {
      this.catTabButtons[catKey].addEventListener('click', () => this.setStyleCategory(catKey, false));
      this.catTabPanels[catKey].addEventListener('beforematch', () => this.setStyleCategory(catKey, false));
    }

    // Studio pointer-drag camera orbit
    this.dragLayerEl.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'customize') return;
      this.dragPointerId = e.pointerId;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.dragMoved = 0;
      this.dragLayerEl.classList.add('is-dragging');
      try {
        this.dragLayerEl.setPointerCapture(e.pointerId);
      } catch {
        /* ignore synthetic events */
      }
    });
    this.dragLayerEl.addEventListener('pointermove', (e) => {
      if (this.mode !== 'customize' || this.dragPointerId !== e.pointerId) return;
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.dragMoved += Math.hypot(dx, dy);
      if (this.dragMoved > 6) {
        this.rotateHintEl.classList.add('is-dismissed');
      }
      this.actions.onOrbitCamera?.(-dx * 0.0085, dy * 0.0055);
    });
    const endDrag = (e: PointerEvent) => {
      if (this.dragPointerId !== e.pointerId) return;
      this.dragPointerId = null;
      this.dragLayerEl.classList.remove('is-dragging');
      try {
        this.dragLayerEl.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    this.dragLayerEl.addEventListener('pointerup', endDrag);
    this.dragLayerEl.addEventListener('pointercancel', endDrag);

    this.tagAnchorEl = this.root.querySelector('.car-tag-anchor')!;
    this.tagNameEl = this.root.querySelector('.car-tag-name')!;
    this.prevBtn = this.root.querySelector('button.car-arrow.prev')!;
    this.nextBtn = this.root.querySelector('button.car-arrow.next')!;
    this.adjBadgeBtn = this.root.querySelector('button.car-adj-badge')!;

    this.dockEl = this.root.querySelector('.garage-dock')!;
    this.goBtn = this.root.querySelector('button.car-select-go')!;
    this.dockUpgradesBtn = this.root.querySelector('#garage-dock-upgrades')!;
    this.dockUpgradesSubEl = this.root.querySelector('.upgrades-sub')!;
    this.dockCustomizeBtn = this.root.querySelector('#garage-dock-customize')!;
    this.dockSwatchRingEl = this.root.querySelector('.dock-swatch-ring')!;
    this.dockCueEl = this.root.querySelector('.dock-cue')!;
    this.dockNewBadgeEl = this.root.querySelector('.dock-new-badge')!;
    this.dockKeyEls = this.root.querySelectorAll('.dock-key');
    this.customizeKeyCapEl = this.root.querySelector('.customize-key-cap')!;
    this.backBtn = this.root.querySelector('button.car-select-back')!;
    this.backTextEl = this.backBtn.querySelector('.back-text')!;

    this.loadStyleCueState();

    this.prevBtn.addEventListener('click', () => this.cycleCar(-1));
    this.nextBtn.addEventListener('click', () => this.cycleCar(1));
    this.adjBadgeBtn.addEventListener('click', () => this.selectAdjacent());
    this.backBtn.addEventListener('click', () => {
      if (!this.handleBack()) this.onBackCb();
    });
    this.goBtn.addEventListener('click', () => this.confirmSelection());
    this.dockUpgradesBtn.addEventListener('click', () => this.setMode('upgrades', true));
    this.dockCustomizeBtn.addEventListener('click', () => this.setMode('customize', true));
  }

  private loadStyleCueState(): void {
    try {
      this.styleSeen = window.localStorage.getItem(STYLE_SEEN_KEY) === '1';
      const rawPaints = window.localStorage.getItem(STYLE_SEEN_PAINTS_KEY);
      if (rawPaints) {
        const parsed: unknown = JSON.parse(rawPaints);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string') this.seenAffordablePaints.add(item);
          }
        }
      }
    } catch {
      /* private mode / unavailable storage */
    }
  }

  private hasUnseenStyleCue(bankNow: number): boolean {
    if (!this.styleSeen) return true;
    for (const p of PAINT_CATALOG) {
      if (
        p.cost > 0 &&
        bankNow >= p.cost &&
        !this.store?.isCosmeticOwned('paint', p.id) &&
        !this.seenAffordablePaints.has(p.id)
      ) {
        return true;
      }
    }
    return false;
  }

  private markStyleCueSeen(): void {
    this.styleSeen = true;
    const bankNow = this.effectiveBank();
    for (const p of PAINT_CATALOG) {
      if (p.cost > 0 && bankNow >= p.cost) {
        this.seenAffordablePaints.add(p.id);
      }
    }
    try {
      window.localStorage.setItem(STYLE_SEEN_KEY, '1');
      window.localStorage.setItem(STYLE_SEEN_PAINTS_KEY, JSON.stringify([...this.seenAffordablePaints]));
    } catch {
      /* ignore private mode storage errors */
    }
  }

  private syncStyleCue(): void {
    const showCue = this.mode !== 'customize' && this.hasUnseenStyleCue(this.effectiveBank());
    this.dockCueEl.hidden = !showCue;
    this.dockNewBadgeEl.hidden = !showCue;
    this.dockCustomizeBtn.classList.toggle('has-cue', showCue);
  }

  setStore(store: GarageStore): void {
    this.store = store;
    this.bank = store.bank;
    this.updateDisplay();
  }

  setActionHandlers(handlers: GarageActionHandlers): void {
    this.actions = handlers;
  }

  setBank(bank: number): void {
    this.bank = bank;
    this.updateDisplay();
  }

  announceStatus(message: string): void {
    this.statusLiveEl.textContent = message;
  }

  getMode(): GarageMode {
    return this.mode;
  }

  setMode(mode: GarageMode, focusTarget = false): void {
    this.mode = mode;
    this.root.dataset.mode = mode;
    this.panelEl.inert = mode === 'customize';
    this.tagAnchorEl.inert = mode === 'customize';
    this.adjBadgeBtn.inert = mode === 'customize';
    this.dockEl.inert = mode !== 'hub';
    this.upgradesTrayEl.inert = mode !== 'upgrades';
    this.studioHeaderEl.inert = mode !== 'customize';
    this.studioTrayEl.inert = mode !== 'customize';
    this.dragLayerEl.inert = mode !== 'customize';

    this.backTextEl.textContent = mode === 'hub' ? 'BACK' : 'BACK TO GARAGE';
    if (mode === 'customize') {
      this.markStyleCueSeen();
      this.rotateHintEl.classList.remove('is-dismissed');
      if (focusTarget) this.catTabButtons[this.activeCategory].focus();
    } else if (mode === 'upgrades') {
      if (focusTarget) {
        const firstEnabled = UPGRADE_TRACKS.map((t) => this.upgRows[t].buyBtn).find((b) => !b.disabled);
        (firstEnabled ?? this.backBtn).focus();
      }
    } else if (focusTarget) {
      if (!this.goBtn.disabled) this.goBtn.focus();
      else this.dockUpgradesBtn.focus();
    }

    this.syncStyleCue();
    this.actions.onModeChange?.(mode);
  }

  handleBack(): boolean {
    if (this.mode !== 'hub') {
      this.setMode('hub', false);
      return true;
    }
    return false;
  }

  setStyleCategory(cat: StyleCategory, focusTab = false): void {
    this.activeCategory = cat;
    for (const key of ['paint', 'livery', 'underglow', 'horn'] as const) {
      const selected = key === cat;
      const btn = this.catTabButtons[key];
      const panel = this.catTabPanels[key];
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.tabIndex = selected ? 0 : -1;
      btn.toggleAttribute('focusgroupstart', selected);
      if (selected) {
        panel.removeAttribute('hidden');
        panel.tabIndex = 0;
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (focusTab) btn.focus();
      } else {
        panel.setAttribute('hidden', 'until-found');
        panel.removeAttribute('tabindex');
      }
    }
  }

  show(v: boolean, initialVehicle: PlayerVehicle = 'alto', bank = this.store?.bank ?? this.bank): void {
    this.bank = this.store ? this.store.bank : bank;
    const idx = this.vehicles.indexOf(initialVehicle);
    this.selectedIndex = idx >= 0 ? idx : 0;
    this.root.classList.toggle('hidden', !v);
    if (v) {
      this.setStyleCategory('paint', false);
      this.setMode('hub', false);
      this.statusLiveEl.textContent = '';
      this.updateDisplay();
    }
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  setOnSelect(cb: (v: PlayerVehicle) => void): void {
    this.onSelectCb = cb;
  }

  setOnChange(cb: (v: PlayerVehicle, adjacent: PlayerVehicle) => void): void {
    this.onChangeCb = cb;
  }

  setOnBack(cb: () => void): void {
    this.onBackCb = cb;
  }

  getCurrentVehicle(): PlayerVehicle {
    return this.vehicles[this.selectedIndex];
  }

  getAdjacentVehicle(): PlayerVehicle {
    return this.vehicles[(this.selectedIndex + 1) % this.vehicles.length];
  }

  cycleCar(dir: number): void {
    this.selectedIndex = (this.selectedIndex + dir + this.vehicles.length) % this.vehicles.length;
    this.updateDisplay();
    this.onChangeCb(this.getCurrentVehicle(), this.getAdjacentVehicle());
  }

  private selectAdjacent(): void {
    const idx = this.vehicles.indexOf(this.adjacentVehicle);
    if (idx >= 0) {
      this.selectedIndex = idx;
      this.updateDisplay();
      this.onChangeCb(this.getCurrentVehicle(), this.getAdjacentVehicle());
    } else {
      this.cycleCar(1);
    }
  }

  private syncSliderCustomProps(val: number): void {
    const clamped = Math.max(-1, Math.min(1, Number.isFinite(val) ? val : 0));
    this.biasSlider.style.setProperty('--attr-min', this.biasSlider.min || '-1');
    this.biasSlider.style.setProperty('--attr-max', this.biasSlider.max || '1');
    this.biasSlider.style.setProperty('--control-value', String(clamped));
    const text =
      Math.abs(clamped) < 0.05
        ? 'BALANCED'
        : clamped < 0
          ? `RACE ${Math.round(-clamped * 100)}%`
          : `DRIFT ${Math.round(clamped * 100)}%`;
    this.biasValEl.textContent = text;
    this.biasSlider.setAttribute('aria-valuetext', text);
  }

  private effectiveBank(): number {
    return this.store ? this.store.bank : this.bank;
  }

  private isUnlocked(v: PlayerVehicle): boolean {
    return this.store ? this.store.isVehicleUnlocked(v) : this.bank >= VEHICLE_COST[v];
  }

  private buildFor(v: PlayerVehicle): VehicleBuild {
    return this.store ? this.store.getBuild(v) : defaultVehicleBuild(v);
  }

  private syncInputLabels(): void {
    const isPad = this.input.lastSource === 'gamepad';
    this.customizeKeyCapEl.textContent = isPad ? 'Y' : 'C';
    this.rotateTextEl.textContent = this.input.gamepadConnected ? 'STICK / DRAG TO ROTATE' : 'DRAG TO ROTATE';
    this.dockKeyEls.forEach((el) => {
      el.hidden = isPad && !el.classList.contains('customize-key-cap');
    });
  }

  updateDisplay(): void {
    const vKey = this.getCurrentVehicle();
    const build = this.buildFor(vKey);
    const meta = deriveShowcaseMeta(vKey, VEHICLE_SHOWCASE[vKey], build);
    const cost = VEHICLE_COST[vKey];
    const bankNow = this.effectiveBank();
    const unlocked = this.isUnlocked(vKey);
    const bankText = `RS ${bankNow.toLocaleString('en-PK')}`;

    this.brandEl.textContent = meta.brand;
    this.modelEl.textContent = meta.model;
    this.perfRatingEl.textContent = String(meta.perfRating);
    this.bankValEl.textContent = bankText;
    this.upgradesBankValEl.textContent = bankText;
    this.studioBankValEl.textContent = bankText;
    this.studioVehTitleEl.textContent = `${meta.brand} ${meta.model}`;

    const totalTiers = build.engine + build.nitrous + build.handling + build.armor;
    const maxHp = maxIntegrityForBuild(build);
    this.buildBadgeEl.textContent = unlocked
      ? `${totalTiers > 0 ? `TUNED ${totalTiers}/12` : 'STOCK'} · ${maxHp} HP`
      : `UNLOCK RS ${cost.toLocaleString('en-PK')}`;
    this.buildBadgeEl.classList.toggle('is-tuned', unlocked && totalTiers > 0);
    this.buildBadgeEl.classList.toggle('is-locked', !unlocked);
    this.dockUpgradesSubEl.textContent = unlocked ? (totalTiers > 0 ? `${totalTiers}/12` : 'STOCK') : 'LOCKED';

    const setStat = (key: 'power' | 'highSpeed' | 'acceleration' | 'nitrous', value: number) => {
      const clamped = Math.max(0, Math.min(10, value));
      this.statRows[key].fill.style.width = `${(clamped * 10).toFixed(1)}%`;
      this.statRows[key].val.textContent = clamped.toFixed(1);
    };
    setStat('power', meta.stats.power);
    setStat('highSpeed', meta.stats.highSpeed);
    setStat('acceleration', meta.stats.acceleration);
    setStat('nitrous', meta.stats.nitrous);

    // 2D handling grid: x (-1 race .. +1 drift), y (-1 road .. +1 off-road)
    const dotLeft = 50 + Math.max(-1, Math.min(1, meta.handlingGrid.x)) * 42;
    const dotTop = 50 - Math.max(-1, Math.min(1, meta.handlingGrid.y)) * 42;
    this.handlingDot.style.left = `${dotLeft.toFixed(1)}%`;
    this.handlingDot.style.top = `${dotTop.toFixed(1)}%`;
    this.handlingDot.style.transform = 'translate(-50%, -50%)';

    const custom = Math.max(0, Math.min(10, Math.round(meta.customizationRating)));
    this.customSegs.forEach((seg, idx) => {
      seg.classList.toggle('on', idx < custom);
    });
    this.customValEl.textContent = `${custom}/10`;
    this.studioCustomValEl.textContent = `${custom}/10`;

    const paintHexCss = `#${meta.paintHex.toString(16).padStart(6, '0')}`;
    this.dockSwatchRingEl.style.setProperty('--swatch-col', paintHexCss);
    this.dockSwatchRingEl.style.backgroundColor = paintHexCss;
    this.syncInputLabels();
    this.syncStyleCue();

    // Sync UPGRADES tray
    for (const track of UPGRADE_TRACKS) {
      const row = this.upgRows[track];
      const tier = build[track];
      row.pips.forEach((pip, i) => pip.classList.toggle('on', i < tier));
      const trackTitle = TRACK_LABELS[track].title;
      if (tier >= MAX_UPGRADE_TIER) {
        row.btnCost.textContent = 'MAX';
        row.buyBtn.disabled = true;
        row.buyBtn.classList.add('is-max');
        row.buyBtn.setAttribute('aria-label', `${trackTitle} MAX`);
      } else {
        const nextTier = (tier + 1) as 1 | 2 | 3;
        const c = upgradeCost(vKey, track, nextTier);
        const canAfford = unlocked && bankNow >= c;
        const txt = `RS ${c.toLocaleString('en-PK')}`;
        row.btnCost.textContent = txt;
        row.buyBtn.disabled = !canAfford;
        row.buyBtn.classList.remove('is-max');
        row.buyBtn.setAttribute('aria-label', `Upgrade ${trackTitle} Tier ${nextTier} — ${txt}`);
      }
    }

    const biasUnlocked = unlocked && build.handling >= 1;
    this.biasSlider.disabled = !biasUnlocked;
    this.biasSlider.value = String(build.handlingBias);
    this.syncSliderCustomProps(build.handlingBias);
    this.biasHintEl.textContent = !unlocked
      ? 'Unlock this vehicle to tune handling'
      : build.handling < 1
        ? 'Install Suspension Tier 1 to unlock tuning'
        : 'Drag toward RACE for grip or DRIFT for slide angle';

    // Sync STUDIO CUSTOMIZE tray swatches & chips
    const syncCosmeticButtons = (
      map: Map<string, HTMLButtonElement>,
      slot: CosmeticSlot,
      equippedId: string,
      labels: Map<string, { label: string; freeTag: string }>,
    ) => {
      for (const [id, btn] of map) {
        const owned = this.store ? this.store.isCosmeticOwned(slot, id) : id === equippedId;
        const equipped = equippedId === id;
        const c = cosmeticCost(slot, id);
        const metaInfo = labels.get(id)!;
        btn.setAttribute('aria-pressed', equipped ? 'true' : 'false');
        btn.classList.toggle('is-equipped', equipped);
        btn.classList.toggle('is-owned', owned);
        btn.disabled = !unlocked || (!owned && bankNow < c);

        const tagEl = btn.querySelector('.swatch-tag, .chip-cost');
        if (tagEl) {
          tagEl.textContent = equipped
            ? slot === 'paint'
              ? 'SELECTED'
              : 'ON'
            : owned
              ? 'OWNED'
              : c === 0
                ? metaInfo.freeTag
                : `RS ${c}`;
        }
        btn.setAttribute(
          'aria-label',
          `${metaInfo.label}${equipped ? ' (equipped)' : owned ? ' (owned)' : c > 0 ? ` — RS ${c}` : ''}`,
        );
      }
    };

    syncCosmeticButtons(
      this.paintBtns,
      'paint',
      build.paint,
      new Map(PAINT_CATALOG.map((p) => [p.id, { label: p.label, freeTag: 'STOCK' }])),
    );
    syncCosmeticButtons(
      this.liveryBtns,
      'livery',
      build.livery,
      new Map(LIVERY_CATALOG.map((l) => [l.id, { label: l.label, freeTag: 'FREE' }])),
    );
    syncCosmeticButtons(
      this.glowBtns,
      'underglow',
      build.underglow,
      new Map(UNDERGLOW_CATALOG.map((g) => [g.id, { label: `${g.label} underglow`, freeTag: 'OFF' }])),
    );
    syncCosmeticButtons(
      this.hornBtns,
      'horn',
      build.horn,
      new Map(HORN_CATALOG.map((h) => [h.id, { label: h.label, freeTag: 'FREE' }])),
    );

    this.tagNameEl.textContent = meta.badgeName;
    this.adjacentVehicle = this.getAdjacentVehicle();
    this.adjBadgeBtn.title = `Switch to ${VEHICLE_SHOWCASE[this.adjacentVehicle].badgeName}`;

    const goTextEl = this.goBtn.querySelector('.go-text');
    if (unlocked) {
      if (goTextEl) goTextEl.textContent = 'DRIVE / SELECT';
      else this.goBtn.textContent = 'DRIVE / SELECT';
      this.goBtn.disabled = false;
      this.goBtn.classList.remove('locked');
    } else {
      const label = `LOCKED · RS ${cost.toLocaleString('en-PK')}`;
      if (goTextEl) goTextEl.textContent = label;
      else this.goBtn.textContent = label;
      this.goBtn.disabled = true;
      this.goBtn.classList.add('locked');
    }
  }

  updateProjection(proj: GarageProjection): void {
    if (!this.visible) return;
    this.adjacentVehicle = proj.adjacentVehicle;

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const isPortraitMobile = vw <= 760 && vh >= 500;

    if (proj.activeAnchor.visible) {
      const minX = isPortraitMobile ? 86 : Math.min(vw * 0.54, 420);
      const maxX = vw - (isPortraitMobile ? 86 : 120);
      const maxY = isPortraitMobile ? vh * 0.42 : vh * 0.54;
      const x = Math.max(minX, Math.min(maxX, proj.activeAnchor.x));
      const y = Math.max(82, Math.min(maxY, proj.activeAnchor.y));
      this.tagAnchorEl.style.left = `${x.toFixed(1)}px`;
      this.tagAnchorEl.style.top = `${y.toFixed(1)}px`;
      this.tagAnchorEl.classList.remove('hidden');
    } else {
      this.tagAnchorEl.style.left = `${(isPortraitMobile ? vw * 0.5 : vw * 0.62).toFixed(1)}px`;
      this.tagAnchorEl.style.top = `${(vh * 0.24).toFixed(1)}px`;
    }

    if (proj.adjacentAnchor.visible) {
      const minX = isPortraitMobile ? 40 : vw * 0.45;
      const maxY = isPortraitMobile ? vh * 0.42 : vh - 130;
      const x = Math.max(minX, Math.min(vw - 36, proj.adjacentAnchor.x));
      const y = Math.max(80, Math.min(maxY, proj.adjacentAnchor.y));
      this.adjBadgeBtn.style.left = `${x.toFixed(1)}px`;
      this.adjBadgeBtn.style.top = `${y.toFixed(1)}px`;
    } else {
      this.adjBadgeBtn.style.left = `${Math.max(vw * 0.45, vw - 64).toFixed(1)}px`;
      this.adjBadgeBtn.style.top = `${(vh * 0.32).toFixed(1)}px`;
    }
    this.adjBadgeBtn.classList.remove('hidden');
  }

  confirmSelection(): void {
    const vKey = this.getCurrentVehicle();
    if (this.isUnlocked(vKey)) {
      this.onSelectCb(vKey);
    }
  }

  pollInput(): void {
    if (!this.visible) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const inTrayOrPanel =
      activeEl instanceof HTMLElement &&
      (this.panelEl.contains(activeEl) ||
        this.upgradesTrayEl.contains(activeEl) ||
        this.studioTrayEl.contains(activeEl));

    this.syncInputLabels();

    if (this.mode === 'customize') {
      const stick = this.input.getRightStick();
      if (Math.abs(stick.x) > 0.01 || Math.abs(stick.y) > 0.01) {
        this.rotateHintEl.classList.add('is-dismissed');
        this.actions.onOrbitCamera?.(stick.x * 0.045, -stick.y * 0.025);
      }
    }

    if (this.input.consumeCustomize()) {
      this.setMode(this.mode === 'customize' ? 'hub' : 'customize', false);
    }
    if (this.input.consumeUpgrades()) {
      this.setMode(this.mode === 'upgrades' ? 'hub' : 'upgrades', false);
    }

    const nav = this.input.consumeMenuNav();
    if (nav !== 0 && this.mode !== 'customize' && !(inTrayOrPanel && activeEl.matches('input, [role="tab"]'))) {
      this.cycleCar(nav);
    }

    const confirm = this.input.consumeConfirm();
    const blockConfirm =
      this.mode !== 'hub' ||
      (activeEl instanceof HTMLElement &&
        (activeEl.matches('input, [role="tab"]') ||
          activeEl === this.dockUpgradesBtn ||
          activeEl === this.dockCustomizeBtn ||
          activeEl === this.backBtn ||
          this.upgradesTrayEl.contains(activeEl) ||
          this.studioTrayEl.contains(activeEl)));
    if (confirm && !blockConfirm) {
      this.confirmSelection();
    }

    if (this.input.consumeBack()) {
      if (!this.handleBack()) this.onBackCb();
    }
  }
}
