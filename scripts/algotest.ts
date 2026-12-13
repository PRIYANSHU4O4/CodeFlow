import { ALGORITHMS } from "../src/engine/algorithms";
for (const a of ALGORITHMS) {
  try {
    const s = a.generate(a.defaults);
    console.log(a.id, s.length, s[s.length-1].op, "|", s[s.length-1].text.slice(0,90));
    if (a.id.endsWith("sort")) { const v:any = s[s.length-1].viz; console.log("  ", v.values); }
  } catch (e:any) { console.log(a.id, "ERR", e.message); }
}
