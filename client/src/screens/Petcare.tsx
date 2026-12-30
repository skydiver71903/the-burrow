/**
 * THE DÉISE (Erik, 2026-12-30): the dog's page on the phone: what he gets this morning or this evening and one tap to
 * say it's done, his medicines (tap one to change it), when the reminders go out and to which phones, and his photos.
 * Mockup approved Dec 30 (the canvas: Phone · Whiskey).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, type CareItem, type CarePet, type CarePhone, type CareState } from '../api.ts';
import { amountText, dayWords, thingName, type CareSlot } from '../../../shared/petcare.ts';
import { clockText, givenFor, givenLine, leftFor, SLOTS, slotItems, useCare } from '../petcare/shared.ts';
import { Icon } from '../icons.tsx';
import { Masthead } from '../ui.tsx';
import './freezer.css';
import './petcare.css';

type Run = (work: () => Promise<CareState>) => Promise<boolean>;
type Sheet = { kind: 'item'; item: CareItem | null } | { kind: 'stock'; id: string } | { kind: 'alerts' } | { kind: 'photos' } | null;
const thumb = (id: string) => `/api/m/pensieve/asset/${id}/thumb`;
const preview = (id: string) => `/api/m/pensieve/asset/${id}/preview`;

export function Petcare({ go }: { go: (path: string) => void }) {
  const { state, problem, run } = useCare(undefined, api.care, 20_000);
  const [sheet, setSheet] = useState<Sheet>(null);
  const pet = state?.pets[0];
  if (!state) return <main className="care-page"><Masthead title="Whiskey" sub="Meals and medicines" /></main>;
  if (!pet) {
    return (
      <main className="care-page"><Masthead title="Meals and medicines" sub="Nothing here yet" />
        <p className="care-empty">No animal has a list yet. Claude has the one line that puts it in.</p>
        <button type="button" className="fz-pill" onClick={() => go('/')}>Back to Today</button>
      </main>
    );
  }
  const first: CareSlot = pet.due ?? (new Date().getHours() < 12 ? 'morning' : 'evening');
  const him = pet.pronoun === 'he' ? 'him' : 'her';
  const his = pet.pronoun === 'he' ? 'His' : 'Her';
  return (
    <main className="care-page">
      <Masthead title={pet.name} sub="Meals and medicines" />
      <div className="care-stack">
        <Picture pet={pet} onOpen={() => setSheet({ kind: 'photos' })} />
        {problem ? <p className="care-problem" role="alert">{problem}</p> : null}
        <SlotCard key={first} pet={pet} slot={first} him={him} run={run} open />
        <SlotCard key={`${first}-other`} pet={pet} slot={first === 'morning' ? 'evening' : 'morning'} him={him} run={run} />
        <section className="care-card">
          <header><h2>{his} food and medicines</h2><button type="button" className="care-link" onClick={() => setSheet({ kind: 'item', item: null })}>+ Add</button></header>
          <p className="care-hint">Tap one to change it. The wall and the alerts follow.</p>
          {pet.items.map((item) => (
            <button key={item.id} type="button" className="care-line" onClick={() => setSheet({ kind: 'item', item })}>
              <span><b>{item.name}</b><small>{[item.strength, item.what].filter(Boolean).join(' ')}</small></span>
              <em>{SLOTS.filter((s) => item[s] !== null).map((s) => <i key={s}>{s === 'morning' ? 'AM' : 'PM'} {amountText(item[s]!, item.unit)}</i>)}</em>
            </button>
          ))}
        </section>
        {pet.items.some((i) => i.kind === 'med') ? (
          <section className="care-card">
            <header><h2>How many are left</h2></header>
            {pet.items.filter((i) => i.kind === 'med').map((item) => (
              <div key={item.id} className="care-line">
                <span><b>{item.name}</b><small className={item.supply?.low ? 'is-low' : ''}>{item.supply ? `${item.supply.left} left · ${item.supply.days} ${item.supply.days === 1 ? 'day' : 'days'}${item.supply.low ? ' · refill soon' : ''}` : 'Not counted yet'}</small></span>
                {item.supply?.low && !item.refill_at ? <button type="button" className="care-link" onClick={() => void run(() => api.careRefill(pet.id, item.id))}>+ To Do</button> : null}
                <button type="button" className="fz-pill" onClick={() => setSheet({ kind: 'stock', id: item.id })}>{item.supply ? 'New bottle' : 'Count them'}</button>
              </div>
            ))}
            {pet.items.some((i) => i.supply?.low && i.refill_at) ? <p className="care-hint">On To Do: {pet.items.filter((i) => i.supply?.low && i.refill_at).map((i) => i.name).join(', ')}.</p> : null}
          </section>
        ) : null}
        <section className="care-card">
          <button type="button" className="care-line" onClick={() => setSheet({ kind: 'alerts' })}>
            <span><b>Reminders</b><small>{pet.alerts ? `From ${clockText(pet.morning)} AM and ${clockText(pet.evening)} PM, on the wall and your phones` : 'Off'}</small></span><em><i>Change</i></em>
          </button>
          <button type="button" className="care-line" onClick={() => setSheet({ kind: 'photos' })}>
            <span><b>{his} photos</b><small>The ones the wall picks from</small></span><em><i>Look through</i></em>
          </button>
        </section>
      </div>
      {sheet?.kind === 'item' ? <ItemSheet pet={pet} item={sheet.item} run={run} problem={problem} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'stock' && pet.items.some((i) => i.id === sheet.id) ? <StockSheet key={sheet.id} pet={pet} item={pet.items.find((i) => i.id === sheet.id)!} run={run} problem={problem} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'alerts' ? <AlertsSheet pet={pet} people={state.people} run={run} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'photos' ? <PhotosSheet pet={pet} onClose={() => setSheet(null)} /> : null}
    </main>
  );
}

function Picture({ pet, onOpen }: { pet: CarePet; onOpen: () => void }) {
  const [list] = useState(() => pet.photos);
  const [n, setN] = useState(0);
  const photo = (list.length ? list : pet.photos)[n];
  return (
    <button type="button" className="care-pic" onClick={onOpen} aria-label={`Look through ${pet.name}'s photos`}>
      {photo && n < 5 ? <img src={preview(photo.id)} alt={pet.name} style={{ objectPosition: `${photo.x}% ${Math.max(0, photo.y - 20)}%` }} onError={() => setN(n + 1)} /> : <Icon name="paw" />}
    </button>
  );
}

function SlotCard({ pet, slot, him, run, open = false }: { pet: CarePet; slot: CareSlot; him: string; run: Run; open?: boolean }) {
  const [shown, setShown] = useState(open);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const all = slotItems(pet, slot);
  const left = leftFor(pet, slot);
  if (!all.length) return null;
  const line = givenLine(pet, slot);
  const picked = left.filter((i) => ticked.has(i.id));
  const send = async (work: () => Promise<CareState>) => { if (busy) return; setBusy(true); if (await run(work)) setTicked(new Set()); setBusy(false); };
  const give = (guest: boolean) => void send(() => api.careDo(pet.id, 'given', { slot, guest, ...(picked.length ? { items: picked.map((i) => i.id) } : {}) }));
  const toggle = (id: string) => setTicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const title = slot === 'morning' ? 'This morning' : 'This evening';
  if (!shown) {
    return (
      <button type="button" className="care-card care-closed" onClick={() => setShown(true)}>
        <b>{title}</b><span>{!left.length ? `all given, ${line}` : line ? `some given, ${line}` : `from ${clockText(pet[slot])} ${slot === 'morning' ? 'AM' : 'PM'}`}</span>
      </button>
    );
  }
  return (
    <section className={`care-card${left.length ? ' is-now' : ''}`}>
      <header><h2>{title}</h2><span>from {clockText(pet[slot])} {slot === 'morning' ? 'AM' : 'PM'}</span></header>
      {all.map((item) => {
        const given = givenFor(pet, slot, item.id);
        const on = !!given || ticked.has(item.id);
        return (
          <button key={item.id} type="button" className={`care-tick${on ? ' is-on' : ''}`} disabled={!!given} aria-pressed={on} onClick={() => toggle(item.id)}>
            <span className="care-box" aria-hidden="true">{on ? <Icon name="check" /> : null}</span><b>{thingName(item, slot)}</b><em>{amountText(item[slot]!, item.unit)}</em>
          </button>
        );
      })}
      {line ? <p className="care-done">{left.length ? 'Some given' : 'All given'}: {line} <button type="button" disabled={busy} onClick={() => void send(() => api.careDo(pet.id, 'undo', { slot }))}>Undo</button></p> : null}
      {left.length ? (
        <>
          <button type="button" className="fz-putin" disabled={busy} onClick={() => give(false)}>{picked.length ? `I gave ${him} the ones ticked` : line ? `I gave ${him} the rest` : `I gave ${him} these`}</button>
          <button type="button" className="care-link is-wide" disabled={busy} onClick={() => give(true)}>A guest did</button>
        </>
      ) : null}
    </section>
  );
}

function Bottom({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="fz-sheet-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="fz-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><button type="button" className="fz-sheet-close" onClick={onClose}>Close</button></header>
        {children}
      </section>
    </div>, document.body);
}

function ItemSheet({ pet, item, run, problem, onClose }: { pet: CarePet; item: CareItem | null; run: Run; problem: string; onClose: () => void }) {
  const [kind, setKind] = useState<'food' | 'med'>(item?.kind ?? 'med');
  const [f, setF] = useState({
    name: item?.name ?? '', unit: item?.unit ?? 'pill', strength: item?.strength ?? '', what: item?.what ?? '',
    morning: item?.morning == null ? '' : String(item.morning), evening: item?.evening == null ? '' : String(item.evening),
  });
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => { const v = e.target.value; setF((was) => ({ ...was, [key]: v })); };
  const amount = (text: string) => (text.trim() === '' ? null : Number(text.trim().replace(',', '.')));
  async function save() {
    const morning = amount(f.morning), evening = amount(f.evening);
    if ([morning, evening].some((n) => n !== null && (!Number.isFinite(n) || n < 0))) { setWrong('How many is a number, or blank for none.'); return; }
    if (!f.name.trim() || (!morning && !evening)) { setWrong('It needs a name, and how many in the morning or the evening.'); return; }
    setBusy(true); setWrong('');
    if (await run(() => api.careItem(pet.id, item?.id ?? null, { kind, name: f.name, unit: f.unit, strength: f.strength, what: f.what, morning, evening }))) onClose();
    else setBusy(false);
  }
  return (
    <Bottom title={item ? `Change ${item.name}` : 'Add something'} onClose={onClose}>
      {item ? null : (
        <div className="fz-chips is-wrap" role="group" aria-label="What is it">
          <button type="button" className={kind === 'med' ? 'is-on' : ''} aria-pressed={kind === 'med'} onClick={() => { setKind('med'); setF((w) => ({ ...w, unit: 'pill' })); }}>A medicine</button>
          <button type="button" className={kind === 'food' ? 'is-on' : ''} aria-pressed={kind === 'food'} onClick={() => { setKind('food'); setF((w) => ({ ...w, unit: 'cup' })); }}>Food</button>
        </div>
      )}
      <label>Name<input value={f.name} maxLength={40} onChange={set('name')} /></label>
      <div className="fz-sheet-row">
        <label>Morning<input inputMode="decimal" value={f.morning} placeholder="none" onChange={set('morning')} /></label>
        <label>Evening<input inputMode="decimal" value={f.evening} placeholder="none" onChange={set('evening')} /></label>
        <label>Of what<input value={f.unit} maxLength={16} placeholder="pill" onChange={set('unit')} /></label>
      </div>
      <label>Strength <em>optional</em><input value={f.strength} maxLength={60} placeholder="5 mg each, 20 mg in all." onChange={set('strength')} /></label>
      <label>What it’s for <em>optional</em><input value={f.what} maxLength={80} onChange={set('what')} /></label>
      {item && item.strength === f.strength && f.strength && (f.morning !== String(item.morning ?? '') || f.evening !== String(item.evening ?? '')) ? <p className="care-hint">You changed how many. Does the strength line still say it right?</p> : null}
      {wrong || problem ? <p className="fz-problem" role="alert">{wrong || problem}</p> : null}
      <button type="button" className="fz-putin" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
      {item ? <button type="button" className="fz-remove" disabled={busy} onClick={() => { if (!sure) { setSure(true); return; } setBusy(true); void run(() => api.careItemOff(pet.id, item.id)).then((ok) => { if (ok) onClose(); else setBusy(false); }); }}>{sure ? `Yes, take ${item.name} off the list` : 'Take it off the list'}</button> : null}
    </Bottom>
  );
}

function StockSheet({ pet, item, run, problem, onClose }: { pet: CarePet; item: CareItem; run: Run; problem: string; onClose: () => void }) {
  const [setting, setSetting] = useState(item.stock === null);
  const [many, setMany] = useState('');
  const [warn, setWarn] = useState(String(pet.warn_days));
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  const n = many.trim() === '' ? null : Number(many.trim().replace(',', '.'));
  const good = n !== null && Number.isFinite(n) && n >= 0 && n <= 5000;
  const total = good ? (setting ? n : (item.stock ?? 0) + n) : null;
  const perDay = (item.morning ?? 0) + (item.evening ?? 0);
  const units = item.unit.endsWith('s') ? item.unit : `${item.unit}s`;
  async function save() {
    const days = Number(warn);
    if (!good) { setWrong('Type how many, as a number.'); return; }
    if (!Number.isInteger(days) || days < 1 || days > 60) { setWrong('The warning is 1 to 60 days ahead.'); return; }
    setBusy(true); setWrong('');
    if (days !== pet.warn_days && !await run(() => api.carePlan(pet.id, { warn_days: days }))) { setBusy(false); return; }
    if (await run(() => api.careStock(pet.id, item.id, setting ? { set: n } : { add: n }))) onClose();
    else setBusy(false);
  }
  return (
    <Bottom title={setting ? `Count the ${item.name}` : `New bottle of ${item.name}`} onClose={onClose}>
      <label>{setting ? `How many ${units} are there now?` : `How many ${units} are in it?`}<input inputMode="decimal" autoFocus value={many} onChange={(e) => { const v = e.target.value; setMany(v); }} /></label>
      {total !== null && perDay > 0 ? <p className="care-hint">{setting ? '' : `With the ${item.stock ?? 0} you have, that’s `}<b>{amountText(total, item.unit)}, {Math.floor(total / perDay)} days</b>.</p> : null}
      <label>Tell us how many days before it runs out?<input inputMode="numeric" value={warn} onChange={(e) => { const v = e.target.value; setWarn(v); }} /></label>
      <p className="care-hint">The same warning goes for all of {pet.pronoun === 'he' ? 'his' : 'her'} medicines. Marking a dose takes it off the count.</p>
      {item.supply?.through && !many ? <p className="care-hint">What’s there now is enough through {dayWords(item.supply.through, pet.day)}.</p> : null}
      {wrong || problem ? <p className="fz-problem" role="alert">{wrong || problem}</p> : null}
      <button type="button" className="fz-putin" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : setting ? 'Save the count' : 'Add the bottle'}</button>
      {item.stock !== null ? <button type="button" className="fz-remove" onClick={() => { setSetting(!setting); setMany(''); }}>{setting ? 'It’s a new bottle' : 'Count is wrong? Set it instead'}</button> : null}
    </Bottom>
  );
}

function AlertsSheet({ pet, people, run, onClose }: { pet: CarePet; people: CareState['people']; run: Run; onClose: () => void }) {
  const [phones, setPhones] = useState<CarePhone[] | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { api.carePhones().then((r) => setPhones(r.phones)).catch(() => { setPhones([]); setProblem('The phones could not be listed.'); }); }, []);
  const save = (p: CarePhone, change: Partial<CarePhone>) => {
    const next = { ...p, ...change };
    api.carePhone(p.phone, { user_id: next.user_id, alerts: next.alerts }).then((r) => { setPhones(r.phones); setProblem(''); }).catch(() => setProblem('That did not save.'));
  };
  return (
    <Bottom title="Reminders" onClose={onClose}>
      <label className="care-switch"><input type="checkbox" checked={pet.alerts} onChange={(e) => { const alerts = e.target.checked; void run(() => api.carePlan(pet.id, { alerts })); }} />Remind us, on the wall and the phones</label>
      <div className="fz-sheet-row">
        <label>Morning from<input type="time" value={pet.morning} onChange={(e) => { const morning = e.target.value; if (morning) void run(() => api.carePlan(pet.id, { morning })); }} /></label>
        <label>Evening from<input type="time" value={pet.evening} onChange={(e) => { const evening = e.target.value; if (evening) void run(() => api.carePlan(pet.id, { evening })); }} /></label>
      </div>
      <p className="fz-sheet-ask">Phones</p>
      {phones === null ? <p className="care-hint">Asking Home Assistant…</p> : phones.length === 0 ? <p className="care-hint">Home Assistant has no phones yet. Each person installs the Home Assistant app, signs in and allows notifications.</p> : phones.map((p) => (
        <div key={p.phone} className="care-phone">
          <label className="care-switch"><input type="checkbox" checked={p.alerts} onChange={(e) => save(p, { alerts: e.target.checked })} />{p.label}</label>
          <select aria-label={`Whose phone is ${p.label}`} value={p.user_id ?? ''} onChange={(e) => save(p, { user_id: e.target.value || null })}>
            <option value="">Whose is it?</option>
            {people.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </select>
        </div>
      ))}
      {problem ? <p className="fz-problem" role="alert">{problem}</p> : null}
    </Bottom>
  );
}

const PAGE = 60;
function PhotosSheet({ pet, onClose }: { pet: CarePet; onClose: () => void }) {
  const [lists, setLists] = useState<{ his: string[]; others: string[]; looked: number; total: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [many, setMany] = useState(PAGE);
  const [problem, setProblem] = useState('');
  useEffect(() => { api.carePhotos(pet.id).then(setLists).catch(() => setProblem('The photos did not answer.')); }, [pet.id]);
  const move = (id: string, his: boolean) => {
    api.carePhoto(pet.id, id, his).then(() => setLists((l) => (l ? { ...l, his: his ? [id, ...l.his] : l.his.filter((x) => x !== id), others: his ? l.others.filter((x) => x !== id) : [id, ...l.others] } : l)))
      .catch(() => setProblem('That did not save.'));
  };
  const shown = (adding ? lists?.others : lists?.his) ?? [];
  return (
    <Bottom title={`${pet.name}’s photos`} onClose={onClose}>
      {lists ? <p className="care-hint">{lists.looked < lists.total ? `Still looking for dogs: ${lists.looked} of ${lists.total} photos so far. ` : `Looked at all ${lists.total} photos. `}{adding ? `Tap any that are ${pet.name}.` : `Tap one that isn’t ${pet.name} to take it out.`}</p> : null}
      <div className="fz-chips" role="group" aria-label="Which photos">
        <button type="button" className={adding ? '' : 'is-on'} aria-pressed={!adding} onClick={() => { setAdding(false); setMany(PAGE); }}>{pet.name} · {lists?.his.length ?? 0}</button>
        <button type="button" className={adding ? 'is-on' : ''} aria-pressed={adding} onClick={() => { setAdding(true); setMany(PAGE); }}>The rest of the album</button>
      </div>
      {problem ? <p className="fz-problem" role="alert">{problem}</p> : null}
      <div className="care-grid">
        {shown.slice(0, many).map((id) => (
          <button key={id} type="button" aria-label={adding ? `This is ${pet.name}` : `Not ${pet.name}: take it out`} onClick={() => move(id, adding)}><img src={thumb(id)} alt="" loading="lazy" /><span aria-hidden="true">{adding ? '+' : '×'}</span></button>
        ))}
      </div>
      {lists && !shown.length ? <p className="care-hint">None here yet.</p> : null}
      {shown.length > many ? <button type="button" className="fz-pill" onClick={() => setMany(many + PAGE)}>Show more</button> : null}
    </Bottom>
  );
}
