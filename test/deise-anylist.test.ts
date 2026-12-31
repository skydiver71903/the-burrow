import { expect, test } from 'bun:test';
import { plan } from '../server/modules/grocery/anylist.ts';

const w = (id: string, name: string, state: 'active' | 'done' = 'active', qty: string | null = null) =>
  ({ id, name, norm_name: name.toLowerCase(), qty_note: qty, state });
const a = (uid: string, summary: string, status = 'needs_action') => ({ uid, summary, status });

test('first meeting: same names are matched, the rest go across', () => {
  const p = plan([w('w1', 'Milk'), w('w2', 'Bread', 'active', '1 loaf')], [], [a('u1', 'milk'), a('u2', 'Eggs'), a('u3', 'Old thing', 'completed')]);
  expect(p.link).toEqual([{ item_id: 'w1', uid: 'u1', summary: 'milk' }]);
  expect(p.addHere.map((x) => x.uid)).toEqual(['u2']);
  expect(p.addThere.map((x) => x.id)).toEqual(['w2']);
  expect(p.doneHere).toEqual([]);
  expect(p.doneThere).toEqual([]);
});

test('checked off on either side is done on the other, once', () => {
  const links = [{ item_id: 'w1', uid: 'u1', summary: 'Milk' }, { item_id: 'w2', uid: 'u2', summary: 'Eggs' }, { item_id: 'w3', uid: 'u3', summary: 'Jam' }];
  const p = plan([w('w1', 'Milk', 'done'), w('w2', 'Eggs'), w('w3', 'Jam')], links, [a('u1', 'Milk'), a('u2', 'Eggs', 'completed')]);
  expect(p.doneThere).toEqual(['u1']);
  expect(p.doneHere.sort()).toEqual(['w2', 'w3']); // completed there, and removed there
  expect(p.unlink.sort()).toEqual(['w1', 'w2', 'w3']);
  expect(p.addHere).toEqual([]);
  expect(p.addThere).toEqual([]);
});

test('an item just sent there is matched by name, not sent again', () => {
  const p = plan([w('w1', 'Butter')], [{ item_id: 'w1', uid: null, summary: 'Butter' }], [a('u9', 'Butter')]);
  expect(p.link).toEqual([{ item_id: 'w1', uid: 'u9', summary: 'Butter' }]);
  expect(p.addThere).toEqual([]);
  expect(p.addHere).toEqual([]);
});

// THE DÉISE (Dec 31): items changed after they're added, on either side
test('an item renamed or re-amounted on the wall is changed in AnyList, and one changed in AnyList is changed here', () => {
  const agreed = { item_id: 'w1', uid: 'u1', summary: 'Milk', note: '1 gal', note_known: 1 };
  const here = plan([w('w1', '2% milk', 'active', '1 gal')], [agreed], [{ ...a('u1', 'Milk'), description: '1 gal' }]);
  expect(here.changeThere).toEqual([{ uid: 'u1', item_id: 'w1', name: '2% milk', note: '1 gal', renamed: true }]);
  expect(here.changeHere).toEqual([]);
  const amount = plan([w('w1', 'Milk', 'active', '2 gal')], [agreed], [{ ...a('u1', 'Milk'), description: '1 gal' }]);
  expect(amount.changeThere).toEqual([{ uid: 'u1', item_id: 'w1', name: 'Milk', note: '2 gal', renamed: false }]);
  const there = plan([w('w1', 'Milk', 'active', '1 gal')], [agreed], [{ ...a('u1', 'Oat milk'), description: '2 cartons' }]);
  expect(there.changeHere).toEqual([{ item_id: 'w1', name: 'Oat milk', note: '2 cartons' }]);
  expect(there.changeThere).toEqual([]);
  const both = plan([w('w1', 'Skim milk', 'active', '1 gal')], [agreed], [{ ...a('u1', 'Oat milk'), description: '1 gal' }]);
  expect(both.changeThere.map((c) => c.name)).toEqual(['Skim milk']);
  const still = plan([w('w1', 'Milk', 'active', '1 gal')], [agreed], [{ ...a('u1', 'Milk'), description: '1 gal' }]);
  expect([still.changeThere, still.changeHere]).toEqual([[], []]);
  // an older link that never knew the amount learns it quietly, without sending anything
  const old = plan([w('w1', 'Milk', 'active', '1 gal')], [{ item_id: 'w1', uid: 'u1', summary: 'Milk' }], [a('u1', 'Milk')]);
  expect([old.changeThere, old.changeHere, old.agree]).toEqual([[], [], [{ item_id: 'w1', summary: 'Milk', note: '1 gal' }]]);
});
