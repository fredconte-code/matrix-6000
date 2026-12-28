// Copyright (c) 2026 Conte Audio Lab
// MASTER's Wi-Fi for Ableton Link (web/sheets.mjs, through web/link.mjs) against a stand-in FM-1 that, as the real one,
// ignores a search or a join until its radio has started: with the Wi-Fi off, with Link just turned on, a radio that
// never starts, the cable pulled.
let failed = 0;
function check(what, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) {
    failed++;
    console.log(`FAIL ${what}: ${g}, want ${w}`);
  }
}

// the page's waits (seconds of them) at a twentieth
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (f, ms = 0, ...args) => realTimeout(f, ms / 20, ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- a document: elements that keep what is set on them and what is put inside */
class Element {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), children: [], style: {}, classList: { toggle() {} }, textContent: "" });
  }
  append(...inside) {
    for (const n of inside) {
      if (n instanceof Element) this.children.push(n);
      else this.textContent += n;
    }
  }
  add(option) { this.append(option); }
  replaceChildren(...inside) { this.children = []; this.append(...inside); }
  setAttribute(k, v) { this[k] = v; }
  get lastChild() { return this.children.at(-1); }
  focus() {}
  remove() {}
}
class Option extends Element {
  constructor(text, value) { super("option"); Object.assign(this, { textContent: text, value }); }
}
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define("document", { createElement: (tag) => new Element(tag) });
define("Option", Option);

/* ---- the FM-1 */
const RADIO_MS = 1500;
const fm1 = { state: "off", starts: true, nets: [], ops: [] };
const WIFI = [0xf0, 0x7d, 0x4c, 0x57];
const input = { id: "i", name: "FM-1", state: "connected", onmidimessage: null };
const output = { id: "o", name: "FM-1", state: "connected", send: receive };
const access = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), onstatechange: null };
define("navigator", { requestMIDIAccess: async () => access });
const say = (bytes) => input.onmidimessage?.({ data: Uint8Array.from(bytes) });

function receive(b) {
  if (!WIFI.every((v, i) => b[i] === v)) return;
  const lines = wifi(b[4]);
  setTimeout(() => {
    for (const l of lines) say([...WIFI, 0x10, ...new TextEncoder().encode(l), 0xf7]);
    say([...WIFI, 0x11, 0xf7]);
  }, 20);
}
function radio() {
  fm1.state = "starting";
  if (fm1.starts) setTimeout(() => { fm1.state = "on"; }, RADIO_MS);
}
function wifi(op) {
  fm1.ops.push(op);
  const up = !["off", "starting"].includes(fm1.state);
  switch (op) {
    case 1: radio(); return [];
    case 2: fm1.state = "off"; fm1.nets = []; return [];
    case 3: if (up) fm1.nets = ["-48 1 ch6 Home", "-70 1 ch11 Home", "-71 0 ch1 guest"]; return [];
    case 4: return [`${fm1.state} ${fm1.state === "connected" ? "Home 10.0.0.2 -50" : "- 0.0.0.0 0"} rx 0/s 0 `];
    case 5: return ["Home", "Studio"];
    case 7: if (up) fm1.state = "connected"; return [];
    case 8: return fm1.nets;
    default: return [];
  }
}

/* ---- the sheet */
const midi = await import("../web/link.mjs");
const { openSheet } = await import("../web/sheets.mjs");
await midi.find([...WIFI, 4, 0xf7], (b) => b[4] === 0x11 || null, () => {});
const page = { midi, unit: { link: false }, layer: new Element("div"), redraw() {} };
openSheet("MASTER", page);

const all = (n) => [n, ...n.children.flatMap(all)];
const group = all(page.layer).find((n) => n.children[0]?.textContent === "Ableton Link over Wi-Fi");
const one = (what, is) => all(group).find(is) ?? check(`${what} is on the sheet`, false, true);
const [state, told] = all(group).filter((n) => n.role === "status");
const search = one("Search", (n) => n.textContent === "Search"), found = one("the networks found", (n) => n.tagName === "SELECT");
const form = one("the form", (n) => n.tagName === "FORM"), name = one("the name", (n) => n.maxLength === 32);
const password = one("the password", (n) => n.maxLength === 63);
const join = async () => {
  form.onsubmit({ preventDefault() {} });
  const button = one("Join", (n) => n.textContent === "Join");
  while (button.disabled) await sleep(100);
};
const OFF = "Wi-Fi off (Ableton Link turns it on)";
await sleep(500);
check("the sheet says the state", state.textContent, OFF);

await search.onclick();
check("a search with the Wi-Fi off finds the networks", told.textContent, "2 found");
check("and offers each once", found.children.map((o) => o.value), ["", "Home", "guest"]);
check("the Wi-Fi is off again", [fm1.state, state.textContent], ["off", OFF]);

name.value = "Home";
password.value = "secret";
await join();
check("a join with the Wi-Fi off joins", told.textContent, "Joined, and kept in the FM-1: Home. Turn Ableton Link on to use it.");
check("the password does not stay on the page", password.value, "");

page.unit.link = true;                                      // Link just turned on: its radio is still starting
Object.assign(fm1, { nets: [], ops: [] });
radio();
await search.onclick();
check("a search while the radio starts waits for it", [told.textContent, fm1.ops.filter((op) => op === 3).length], ["2 found", 1]);
check("and leaves the Wi-Fi on", [fm1.state, fm1.ops.includes(1), fm1.ops.includes(2)], ["on", false, false]);

radio();
name.value = "Home";
await join();
check("a join while the radio starts waits for it", told.textContent, "Joined, and kept in the FM-1: Home.");

page.unit.link = false;
Object.assign(fm1, { state: "off", starts: false, ops: [] });
await search.onclick();
check("a radio that does not start is said", told.textContent, "The FM-1's Wi-Fi did not start");
check("nothing is searched, and the Wi-Fi is off again", [fm1.ops.includes(3), fm1.state], [false, "off"]);
check("the button is back", search.disabled, false);

Object.assign(fm1, { state: "off", starts: true });
const pulled = search.onclick();
await sleep(1000);
output.state = "disconnected";
access.onstatechange({ port: output });
await pulled;
check("the cable pulled is said", told.textContent, "The FM-1 did not answer");

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("linkwifi.mjs: all passed");
process.exit(0);
