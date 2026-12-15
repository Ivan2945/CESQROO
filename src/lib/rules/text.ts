// Text helpers shared by the server and the browser (no rulebook data imported here).

export function normalizeText(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

const STOP = new Set(
  (
    "a an and are as at be by for from has have if in into is it its may must no not of on or shall such that the their then there these this to was were which will with within without any all other than also been can each " +
    "el la los las un una unos unas de del al y o u en por para con sin que se su sus es son ser como mas pero lo le les me mi mis tu te si no ya este esta estos estas ese esa eso hay puede pueden debe deben cual cuales cuando donde quien qué cómo cuanto cuanta cuantos cuantas sobre entre hasta desde ante tiene tienen pasa"
  ).split(" "),
);

function stem(w: string) {
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function tokens(s: string) {
  return normalizeText(s)
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}
