/* -------------------------------------------------------------------------------------------------
 * factions.js — Faction Reputation (Standalone) v0.3.26
 * - Kompatibel mit Foundry VTT 12 und 13+
 * - Verwendet ApplicationV2/FormApplicationV2, fällt auf V1 (Application/FormApplication) zurück
 * - Features:
 *    • Draggable Dock mit Balken (Schwellenlinien, Tooltip, Farben)
 *    • Factions Manager (Add/Edit/Delete, -2500..2500, max 10)
 *    • Globale Speicherung (world setting)
 *    • Actor- & Prototype-Token Integration (Dropdown „Faction“)
 *    • Token-Label über/unter Token (client setting)
 *    • Option: Zahlen im Dock farblich einfärben (client setting)
 * ------------------------------------------------------------------------------------------------- */

const MODULE_ID = "factions-rep";
window.FR_DEBUG = true; // set false to silence logs
const frlog = (...a)=>{ if (window.FR_DEBUG) console.debug(`[${MODULE_ID}]`, ...a); };

// ---- Compatibility Layer (V2 wenn vorhanden, sonst V1) ------------------------------------------
const AppV2     = foundry?.applications?.api?.ApplicationV2     ?? Application;
const FormAppV2 = foundry?.applications?.api?.FormApplicationV2 ?? FormApplication;

// ---- Settings Keys ------------------------------------------------------------------------------
const SETTING_FACTIONS         = "factions";          // world: Array<Faction>
const SETTING_DOCK_POS         = "dockOptions";       // client: {top:number,left:number|null}
const SETTING_COLOR_VALUES     = "colorValues";       // client: boolean

// ---- Utils --------------------------------------------------------------------------------------
const clamp = (n,min,max)=>Math.max(min,Math.min(max,n));
const pctFromValue = (v)=> clamp(Math.round(((Number(v)||0)+2500)/50), 0, 100); // -2500..2500 -> 0..100
const dup = (x)=>foundry.utils.duplicate(x);
const merge = (a,b)=>foundry.utils.mergeObject(a,b);
const rid = ()=>foundry.utils.randomID();
const toArray = (maybe)=> Array.isArray(maybe) ? maybe : Object.values(maybe ?? {});

function getFactions(){
  return dup(game.settings.get(MODULE_ID, SETTING_FACTIONS) ?? []);
}
async function saveFactions(arr){
  return game.settings.set(MODULE_ID, SETTING_FACTIONS, arr);
}
function standingLabel(v){
  v=Number(v)||0;
  if (v<=-2000) return "Hostile";
  if (v<=-1)    return "Unfriendly";
  if (v<=500)   return "Neutral";
  if (v<=2000)  return "Good";
  return "Friendly";
}
function standingColor(v){
  v=Number(v)||0;
  if (v<=-2000) return "#ff3b3b";  // Hostile: Rot
  if (v<=-1)    return "#d97706";  // Unfriendly: Dunkelorange
  if (v<=500)   return "#9ca3af";  // Neutral: Grau
  if (v<=2000)  return "#065f46";  // Good: Dunkelgrün
  return "#22c55e";                // Friendly: Hellgrün
}

// ---- Tooltip (DOM) ------------------------------------------------------------------------------
let FR_TOOLTIP;
function ensureTooltip(){
  if (!FR_TOOLTIP){
    FR_TOOLTIP = document.createElement("div");
    FR_TOOLTIP.className = "fr-tooltip";
    document.body.appendChild(FR_TOOLTIP);
  }
  return FR_TOOLTIP;
}
function showTooltip(text, x, y, standing){
  try{
    const tip = ensureTooltip();
    tip.textContent = text;
    tip.dataset.standing = (standing||"neutral").toLowerCase();
    tip.style.display = "block";
    tip.style.left = (x + 12) + "px";
    tip.style.top  = (y + 12) + "px";
  }catch(e){}
}
function hideTooltip(){ try{ if (FR_TOOLTIP) FR_TOOLTIP.style.display = "none"; }catch(e){} }

// ------------------------------------------------------------------------------------------------
// FactionsManager (Form)  — V2 wenn möglich; API & Verhalten bleiben gleich
// ------------------------------------------------------------------------------------------------
class FactionsManager extends FormAppV2 {
  static get defaultOptions(){
    // In V2 wird DEFAULT_OPTIONS verwendet; V1 nutzt defaultOptions
    const base = super.defaultOptions ?? {};
    const opts = {
      id: `${MODULE_ID}-manager`,
      title: "Manage Factions",
      template: "modules/factions-rep/templates/factions-manager.html",
      width: 1024,
      height: "auto",
      resizable: true
    };
    return merge(base, opts);
  }

  // V2: _prepareContext; V1: getData
  async _prepareContext(_options){
    return this._dataCommon();
  }
  getData(){ // V1 fallback
    return this._dataCommon();
  }
  _dataCommon(){
    const facs = getFactions();
    facs.forEach(f=>{
      f.color = f.color || "#3b82f6";
      f.icon  = f.icon  || "fa-solid fa-flag";
      f.value = Number.isFinite(f.value) ? f.value : 0;
      f.desc  = f.desc  || "";
    });
    return { facs };
  }

  // V2: Form handler
  static async _updateObject(event, formData){
    // nur V1; in V2 benutzen wir form handler in constructor via setSubmitListener (unten). Aber da wir beides unterstützen:
  }

  // V1: _updateObject
  async _updateObjectV1(event, formData){
    await this._saveFromFormData(formData);
  }

  async _saveFromFormData(formData){
    // formData kann in V2/12 anders kommen → expandObject für V1, in V2 geben wir bereits Object
    const expanded = foundry.utils.expandObject(formData);
    let facs = expanded.factions ?? [];
    facs = toArray(facs);

    const clean = facs
      .filter(f=>f?.name?.trim?.())
      .slice(0,10)
      .map(f=>({
        id: f.id || (f.name?.toLowerCase?.().replace(/\s+/g,"-") || rid()),
        name: f.name,
        value: clamp(Number(f.value ?? 0), -2500, 2500),
        color: f.color || "#3b82f6",
        icon: f.icon || "fa-solid fa-flag",
        desc: (f.desc || "").substring(0,500),
        abbr: String(f.abbr||"").substring(0,5)
      }));

    await saveFactions(clean);
    FactionsDock.rerender?.();
    canvas?.tokens?.placeables?.forEach(t=>t.refresh());
    ui.notifications?.info("Factions saved.");
  }

  // Listener — gleiche Logik für V1/V2
  activateListeners(html){
    super.activateListeners?.(html);
    const $html = html instanceof jQuery ? html : $(html);

    // V2-Form-Submit abfangen: (V1 übernimmt _updateObject)
    if (this.setSubmitListener){ // V2
      this.setSubmitListener(async (event, form, formData)=>{
        await this._saveFromFormData(formData);
      });
    } else {
      // V1 → nichts tun, _updateObject wird vom Framework aufgerufen
      this._updateObject = this._updateObjectV1.bind(this);
    }

    $html.find(".add-faction").on("click", async ()=>{
      const facs = getFactions();
      if (facs.length >= 10) return ui.notifications?.warn("Maximum 10 factions allowed.");
      facs.push({ id: rid(), name: "", value: 0, color: "#3b82f6", icon: "fa-solid fa-flag", desc: "" });
      await saveFactions(facs);
      this.render(true);
    });

    $html.find(".delete-faction").on("click", async ev=>{
      const idx = Number(ev.currentTarget.dataset.index);
      const facs = getFactions();
      facs.splice(idx,1);
      await saveFactions(facs);
      this.render(true);
    });

    // FilePicker
    $html.find(".file-picker").on("click", ev=>{
      const target = ev.currentTarget.dataset.target;
      const input  = $html[0].querySelector(`[name="${target}"]`);
      new FilePicker({ type: "image", callback: path => { input.value = path; } }).render(true);
    });
  }
}

// ------------------------------------------------------------------------------------------------
// FactionsDock (UI im HUD) — V2 wenn möglich; V1 kompatibel
// ------------------------------------------------------------------------------------------------
class FactionsDock extends AppV2 {
  static APP_ID = `${MODULE_ID}-dock`;

  static ensure(){
    if (!this._instance) this._instance = new FactionsDock();
    this._instance.render(true);
  }
  static rerender(){ this._instance?.render(false,{focus:false}); }

  static get defaultOptions(){
    const base = super.defaultOptions ?? {};
    const opts = { id: this.APP_ID, popOut: false };
    return merge(base, opts);
  }

  // V2: _renderHTML; V1: wir bauen im DOM
  async _renderHTML(_ctx,_opts){
    // Wird nur in V2 verwendet, aber wir liefern HTML string (wird vom Framework gerendert)
    return this._buildHTML();
  }

  render(force, opts={}){
    // In V1: eigener Render
    if (super.render){
      // V1 Application hat render() → wir umgehen Popout und bauen selbst in DOM
      const dock = document.getElementById(FactionsDock.APP_ID) ?? this._create();
      this._sync(dock);
      return this;
    } else {
      // In V2 handled die Basisklasse HTML; wir hängen trotzdem in die Seite
      return super.render(force, opts);
    }
  }

  _create(){
    const el = document.createElement("section");
    el.id = FactionsDock.APP_ID;
    el.classList.add("factions-dock", MODULE_ID);
    document.body.appendChild(el);

    // Position
    el.style.position = "fixed";
    const pos = game.settings.get(MODULE_ID, SETTING_DOCK_POS) ?? { top:60, left:null };
    if (pos.top!=null)  el.style.top  = pos.top + "px";
    if (pos.left!=null) el.style.left = pos.left + "px"; else el.style.right = "8px";

    // Drag
    let isDrag=false, sx, sy, st, sl;
    const move = (ev)=>{
      if (!isDrag) return;
      const dy = ev.clientY - sy;
      const dx = ev.clientX - sx;
      el.style.top  = (st + dy) + "px";
      el.style.left = (sl + dx) + "px";
      el.style.right= "auto";
    };
    const up = ()=>{
      if (!isDrag) return;
      isDrag=false;
      document.removeEventListener("mousemove",move);
      document.removeEventListener("mouseup",up);
      game.settings.set(MODULE_ID, SETTING_DOCK_POS, {
        top: parseInt(el.style.top),
        left: parseInt(el.style.left)
      });
    };
    el.addEventListener("mousedown",(ev)=>{
      if (ev.target.closest("a,button,input,textarea,.fr-bar")) return; // nicht interaktive Elemente ziehen
      isDrag=true;
      sx=ev.clientX; sy=ev.clientY; st=el.offsetTop; sl=el.offsetLeft;
      document.addEventListener("mousemove",move);
      document.addEventListener("mouseup",up);
      ev.preventDefault();
    });

    return el;
  }

  _sync(el){
    el.innerHTML = this._buildHTML();
    this._bindEvents(el);
  }

  _buildHTML(){
    const facs = getFactions();
    const colorValues = game.settings.get(MODULE_ID, SETTING_COLOR_VALUES) === true;
    const rows = facs.map(f=>{
      const pct = pctFromValue(f.value);
      const label = standingLabel(f.value);
      const color = standingColor(f.value);
      const valColorStyle = colorValues ? ` style="color:${color}"` : "";
      let iconHtml = "";
      if (f.icon?.match?.(/\.(png|jpg|jpeg|webp|gif)$/i)) iconHtml = `<img src="${f.icon}" class="fr-icon">`;
      else iconHtml = `<i class="${f.icon||"fa-solid fa-flag"}"></i>`;
            return `
      <div class="fr-row" data-id="${f.id}">
        ${iconHtml}
        <div class="fr-name">
          <a class="fr-link" data-fid="${f.id}">${f.name}</a>
          <div class="fr-abbr">${(f.abbr||"")}</div>
        </div>
        <div class="fr-bar" data-label="${label}" data-value="${f.value}" data-color="${color}">
          <div class="fr-markers"></div>
          <div class="fr-fill" style="width:${pct}%; background:${color};"></div>
        </div>
        <span class="fr-val"${valColorStyle}>${f.value}</span>
      </div>`;
    }).join("");

    // Hinweis: Marker: -2000 (10%), 0 (50%), 500 (60%), 2000 (90%), 2500 (100%)
    return `
    ${rows}
    `;
  }

  _bindEvents(root){
    // Marker einzeichnen
    root.querySelectorAll(".fr-bar").forEach(bar=>{
      const markers = bar.querySelector(".fr-markers");
      if (markers) {
        markers.innerHTML = "";
        [10,50,60,90,100].forEach(p=>{
          const m = document.createElement("div");
          m.className = "fr-marker";
          m.style.left = p + "%";
          markers.appendChild(m);
        });
      }
      // Tooltip
      const onEnter = ev=>{
        const label = bar.dataset.label;
        const value = bar.dataset.value;
        showTooltip(`${label} (${value})`, ev.clientX, ev.clientY, label?.toLowerCase?.());
      };
      const onMove = ev=>{
        const label = bar.dataset.label;
        showTooltip(FR_TOOLTIP?.textContent ?? "", ev.clientX, ev.clientY, label?.toLowerCase?.());
      };
      const onLeave = ()=> hideTooltip();
      bar.addEventListener("mouseenter", onEnter);
      bar.addEventListener("mousemove", onMove);
      bar.addEventListener("mouseleave", onLeave);
    });

    // Link → Dialog
    root.querySelectorAll(".fr-link").forEach(link=>{
      link.addEventListener("click", ev=>{
        const id = ev.currentTarget.dataset.fid;
        const f = getFactions().find(x=>x.id===id);
        if (!f) return;
        const label = standingLabel(f.value);
        new Dialog({
          title: f.name,
          content: `<p><b>Standing:</b> ${label} (${f.value})</p><p>${f.desc||"No description available."}</p>`,
          buttons: { ok: { label: "Close" } }
        }).render(true);
      });
    });
  }
}

// ------------------------------------------------------------------------------------------------
// TokenConfig & ActorSheet — Faction Dropdown
// ------------------------------------------------------------------------------------------------


function injectTokenFactionField(app, html/*, data*/){
  try{
    const facs = getFactions();
    frlog("renderTokenConfig: factions", facs);
    const tokenDoc = app.object;
    const current = tokenDoc.getFlag(MODULE_ID,"factionId") ?? tokenDoc.actor?.getFlag(MODULE_ID,"factionId") ?? "";
    const options = facs.map(f=> `<option value="${f.id}" ${current===f.id?"selected":""}>${f.name}</option>`).join("");

    const $html = html instanceof jQuery ? html : $(html);
    let $form = $html.find("form");
    if (!$form.length) $form = $html; // ultimate fallback

    const htmlField = `<div class="form-group fr-faction-field">
      <label>Faction</label>
      <select name="flags.${MODULE_ID}.factionId">
        <option value="">— None —</option>${options}
      </select>
    </div>`;

    // Prefer after 'disposition', but fallback to end of form
    let placed = false;
    try{
      const $disp = $html.find('select[name="disposition"], select[name$="disposition"]').first();
      if ($disp.length){
        const $grp = $disp.closest(".form-group");
        if ($grp.length){ $grp.after(htmlField); placed = true; }
      }
    }catch(_) {}
    if (!placed) $form.append(htmlField);

    const $select = $html.find(`select[name="flags.${MODULE_ID}.factionId"]`).first();
    frlog("injectTokenFactionField -> select found?", !!$select.length, "current:", current);
    $select.on("change", async (ev)=>{
      const val = ev.currentTarget.value || null;
      try{
        frlog("set token flag factionId =", val);
        await tokenDoc.setFlag(MODULE_ID, "factionId", val);
      }catch(e){ console.error(`${MODULE_ID} | set token faction flag`, e); }
    });
  }catch(e){ console.error(`${MODULE_ID} | injectTokenFactionField`, e); }
}

function injectActorFactionField(app, html/*, data*/){
  try{
    const facs = getFactions();
    const current = app.actor.getFlag(MODULE_ID,"factionId") ?? "";
    const options = facs.map(f=> `<option value="${f.id}" ${current===f.id?"selected":""}>${f.name}</option>`).join("");
    const field = document.createElement("div");
    field.className = "form-group fr-faction-field";
    field.innerHTML = `<label>Faction</label>
      <select name="flags.${MODULE_ID}.factionId">
        <option value="">— None —</option>${options}
      </select>`;
    const target = html[0].querySelector(".sheet-header") || html[0].querySelector("form");
    if (target) target.prepend(field);
  }catch(e){ console.error(`${MODULE_ID} | injectActorFactionField`, e); }
}

// ------------------------------------------------------------------------------------------------
// Hooks: init / ready / renders
// ------------------------------------------------------------------------------------------------
Hooks.once("init", ()=>{
  // Settings
  game.settings.register(MODULE_ID, SETTING_FACTIONS,        { name:"Factions", scope:"world",  config:false, type:Array,  default:[] });
  game.settings.register(MODULE_ID, SETTING_DOCK_POS,        { name:"Dock Options", scope:"client", config:false, type:Object, default:{top:60,left:null} });
  game.settings.register(MODULE_ID, SETTING_COLOR_VALUES,    { name:"Colorize Values", hint:"Color the numeric reputation value using the standing color in the dock.", scope:"client", config:true, type:Boolean, default:false });
  // Settings Menu: Manager
  if (game.settings.registerMenu) {
    game.settings.registerMenu(MODULE_ID, "factionsConfig", {
      name: "Manage Factions",
      label: "Configure Factions",
      hint: "Open a configuration menu to manage factions.",
      type: FactionsManager,
      restricted: true
    });
  }

  // API
  const api = {
    getFactions,
    setActorFaction: async (actor, factionId)=>{
      if (!actor?.isOwner && !game.user.isGM) throw new Error("No permission to set actor faction");
      return actor.setFlag(MODULE_ID, "factionId", factionId || null);
    },
    upsert: async (faction)=>{
      if (!game.user.isGM) throw new Error("Only GM can manage factions");
      const facs = getFactions();
      const f = {
        id: String(faction.id ?? faction.name ?? rid()).toLowerCase().replace(/\s+/g,"-"),
        name: String(faction.name ?? "Faction"),
        value: clamp(Number(faction.value ?? 0), -2500, 2500),
        color: faction.color || "#3b82f6",
        icon: faction.icon || "fa-solid fa-flag",
        desc: String(faction.desc ?? "")
      };
      const idx = facs.findIndex(x=>x.id===f.id);
      if (idx>=0) facs[idx]=f;
      else {
        if (facs.length>=10) return ui.notifications?.error("Maximum 10 factions allowed");
        facs.push(f);
      }
      await saveFactions(facs);
      Hooks.callAll(`${MODULE_ID}.changed`, f);
      return f;
    },
    remove: async (id)=>{
      if (!game.user.isGM) throw new Error("Only GM can manage factions");
      let facs = getFactions();
      facs = facs.filter(f=>f.id!==id);
      await saveFactions(facs);
      Hooks.callAll(`${MODULE_ID}.removed`, id);
    }
  };
  (game.modules.get(MODULE_ID) ?? {}).api = api;
});

Hooks.once("ready", ()=>{
  const facs = getFactions();
  if (facs.length>10) saveFactions(facs.slice(0,10));

  // Dock
  FactionsDock.ensure();

  // Re-render on module settings change
  Hooks.on("updateSetting",(setting)=>{
    if (!setting?.key?.includes?.(MODULE_ID)) return;
    FactionsDock.rerender();
    canvas?.tokens?.placeables?.forEach(t=>t.refresh());
  });

  // Inject fields
  Hooks.on("renderTokenConfig", injectTokenFactionField);
  Hooks.on("renderActorSheet",  injectActorFactionField);

  // Token label draw/refresh
// removed updateToken hook
});
