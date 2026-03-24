/**
 * skins.js — Block skin catalogue & SkinSystem
 *
 * Skins replace game.COLORS for all block rendering.
 * Owned skins are persisted in localStorage as a JSON array of skin IDs.
 * Active skin ID is stored separately so it survives new purchases.
 */

export const SKIN_CATALOG = [
  {
    id:     'default',
    name:   '기본',
    icon:   '🎨',
    price:  0,
    colors: [
      '#E63946','#F4A261','#E9C46A','#2A9D8F',
      '#457B9D','#A8DADC','#06D6A0','#EF476F',
      '#FFD166','#118AB2','#7B2D8B','#E76F51',
    ],
  },
  {
    id:     'neon',
    name:   '네온',
    icon:   '💜',
    price:  500,
    colors: [
      '#FF00FF','#00FFFF','#BF5FFF','#00E5FF',
      '#FF4DFF','#4DFFFF','#CC00FF','#00CCFF',
      '#FF33CC','#33CCFF','#FF0099','#0099FF',
    ],
  },
  {
    id:     'pastel',
    name:   '파스텔',
    icon:   '🌸',
    price:  500,
    colors: [
      '#FFB3BA','#FFDFBA','#FFFFBA','#BAFFC9',
      '#BAE1FF','#E8BAFF','#FFB3E6','#B3FFD9',
      '#FFD9B3','#B3D9FF','#F9B3FF','#C9FFB3',
    ],
  },
  {
    id:     'fire',
    name:   '불꽃',
    icon:   '🔥',
    price:  500,
    colors: [
      '#FF4500','#FF6600','#FF8C00','#FFA500',
      '#FFD700','#FF3300','#FF5500','#FF7700',
      '#FF9900','#FFBB00','#FF2200','#FF4400',
    ],
  },
];

const OWNED_KEY  = 'sr_owned_skins';
const ACTIVE_KEY = 'sr_active_skin';

function _loadOwned() {
  try { return JSON.parse(localStorage.getItem(OWNED_KEY) || '["default"]'); }
  catch { return ['default']; }
}

export class SkinSystem {
  constructor() {
    this._owned  = new Set(_loadOwned());
    this._owned.add('default');   // always owned
    this._active = localStorage.getItem(ACTIVE_KEY) || 'default';
    // Validate stored active skin is owned; fallback to default
    if (!this._owned.has(this._active)) this._active = 'default';
  }

  get catalog()      { return SKIN_CATALOG; }
  get activeSkinId() { return this._active; }

  getActiveSkin() {
    return SKIN_CATALOG.find(s => s.id === this._active) ?? SKIN_CATALOG[0];
  }

  isOwned(id) { return this._owned.has(id); }

  /**
   * Purchase a skin (coin check is the caller's responsibility).
   * Returns the skin price on success, 0 if already owned or not found.
   */
  buy(id) {
    const skin = SKIN_CATALOG.find(s => s.id === id);
    if (!skin || this._owned.has(id)) return 0;
    this._owned.add(id);
    this._save();
    return skin.price;
  }

  /** Unlock a skin without coin cost (e.g. from IAP bundle). */
  unlock(id) {
    if (!SKIN_CATALOG.find(s => s.id === id)) return;
    this._owned.add(id);
    this._save();
  }

  /** Equip an owned skin. Returns its colors array, or null if not owned. */
  activate(id) {
    if (!this._owned.has(id)) return null;
    this._active = id;
    localStorage.setItem(ACTIVE_KEY, id);
    return this.getActiveSkin().colors;
  }

  _save() {
    localStorage.setItem(OWNED_KEY, JSON.stringify([...this._owned]));
  }
}
