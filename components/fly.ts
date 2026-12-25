/** People who ask their device for less motion get none of this. */
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Throws a dish from Genie into the dabba, or onto the dabba button when the dabba is hidden. The lid hops as it lands. */
export function fly(dishId: string, order: number) {
  const tier = document.querySelector<HTMLElement>(`[data-tier="${CSS.escape(dishId)}"]`), plate = tier?.querySelector<SVGElement>(".plate");
  const from = [...document.querySelectorAll("main [role=status] svg")].at(-1) ?? [...document.querySelectorAll("main .plate")].at(-1);
  if (!tier || !plate || !from || calm() || document.hidden) return;
  tier.getAnimations().forEach((a) => a.finish()); // measure where the tier will rest
  const seen = tier.offsetParent !== null, button = document.querySelector("[aria-controls=dabba]");
  const a = from.getBoundingClientRect(), b = (seen ? plate : button)?.getBoundingClientRect();
  if (!b?.width) return;
  const size = 88, copy = plate.cloneNode(true) as SVGElement;
  copy.setAttribute("class", "plate"); copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, { position: "fixed", left: "0", top: "0", width: `${size}px`, height: `${size}px`, zIndex: "40", pointerEvents: "none" });
  document.body.append(copy);
  const at = (r: DOMRect, scale: number, turn: number, lift = 0) => `translate(${r.x + r.width / 2 - size / 2}px, ${r.y + r.height / 2 - size / 2 - lift}px) scale(${scale}) rotate(${turn}deg)`;
  const mid = new DOMRect((a.x + b.x) / 2, Math.min(a.y, b.y), b.width, b.height);
  if (seen) plate.style.opacity = "0";
  const done = () => { copy.remove(); plate.style.opacity = ""; };
  const flight = copy.animate([
    { transform: at(a, 0.2, -200), opacity: 0 }, { transform: at(mid, 1.25, -40, 60), opacity: 1, offset: 0.5, easing: "cubic-bezier(0.5, 0, 0.8, 0.6)" }, { transform: at(b, seen ? b.width / size : 0.3, 0), opacity: 1 },
  ], { duration: 850, delay: order * 160, easing: "cubic-bezier(0.2, 0.7, 0.5, 1)", fill: "backwards" });
  flight.oncancel = done;
  flight.onfinish = () => {
    done();
    const hop = [{ translate: "0 0" }, { translate: "0 -14px", offset: 0.35 }, { translate: "0 2px", offset: 0.75 }, { translate: "0 0" }];
    (seen ? document.querySelector("#dabba .lid") : button)?.animate(hop, { duration: 420, easing: "ease-out" });
    if (seen) plate.animate([{ scale: "1.18 0.86" }, { scale: "0.95 1.06" }, { scale: "1" }], { duration: 320, easing: "ease-out" });
  };
}
