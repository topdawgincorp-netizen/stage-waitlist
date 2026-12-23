/* The motion on top of the painted stage: sweeping lights, spinning record, live screen, people, haze.
   Coordinates are the SVG's 640x400, matching scripts/waitlist-stage-art.mjs. Pauses with the tour. */
(() => {
  const ph = document.getElementById('reelPhone'), svg = ph && ph.querySelector('.bs');
  if (!svg) return;
  const part = (n) => svg.querySelector(`.bp[data-n="${n}"]`);
  const add = (el, html) => el.insertAdjacentHTML('beforeend', html);
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const COL = ['#b8a9ff', '#4de8c2', '#f5c842', '#ff6b8a'], LAMP = [150, 263, 377, 490];
  const style = document.createElement('style');
  style.textContent = `
.bs *{transform-box:view-box}
.bs .bp.now{filter:none}
.bs .bp[data-n="0"]{transform:translateY(90px) scale(.8);transform-origin:320px 320px}
.bs .bp[data-n="1"]{transform:translateY(-150px)}
.bs .bp[data-n="2"]{transform:translateX(110px)}
.bs .bp[data-n="3"]{transform:scale(.2);transform-origin:320px 160px}
.bs .bp[data-n="4"]{transform:translateX(-140px)}
.bs .bp.crowd{transform:translateY(120px)}
.bs .bp.mic{transform:translateY(-190px)}
.bs .bp.in{transform:none}
.bs .beam{animation:lv-sweep 3.6s ease-in-out infinite alternate}
${LAMP.map((x, i) => `.bs .beam:nth-of-type(${i + 1}){transform-origin:${x}px 82px;animation-delay:-${i * 1.3}s;animation-duration:${3 + i * 0.45}s}`).join('')}
@keyframes lv-sweep{from{transform:rotate(-11deg);opacity:.6}to{transform:rotate(11deg);opacity:1}}
.lv-pulse{animation:lv-pulse 1.1s ease-in-out infinite alternate}@keyframes lv-pulse{from{opacity:.25}to{opacity:1}}
.lv-chase{animation:lv-chase 1.4s linear infinite}@keyframes lv-chase{0%,40%,100%{opacity:0}12%{opacity:1}}
.lv-spin{transform-box:fill-box;transform-origin:50% 50%;animation:lv-spin 1.8s linear infinite}@keyframes lv-spin{to{transform:rotate(360deg)}}
.lv-bar{transform-box:fill-box;transform-origin:50% 100%;animation:lv-bar .42s ease-in-out infinite alternate}@keyframes lv-bar{from{transform:scaleY(.25)}to{transform:scaleY(1)}}
.lv-scan{animation:lv-scan 2.6s linear infinite}@keyframes lv-scan{from{transform:translateY(0)}to{transform:translateY(104px)}}
.lv-tick{animation:lv-tick 7s linear infinite}@keyframes lv-tick{from{transform:translateX(170px)}to{transform:translateX(-250px)}}
.lv-walk{animation:lv-walk 4.2s linear infinite}@keyframes lv-walk{0%{transform:translateX(52px);opacity:0}15%{opacity:1}80%{opacity:1}100%{transform:translateX(-30px);opacity:0}}
.lv-step{animation:lv-step .35s ease-in-out infinite alternate}@keyframes lv-step{to{transform:translateY(-2.5px)}}
.lv-neon{animation:lv-neon 2.7s steps(1) infinite}@keyframes lv-neon{0%,100%{opacity:1}8%{opacity:.15}11%{opacity:1}52%{opacity:.3}55%{opacity:1}}
.lv-haze{animation:lv-haze 11s ease-in-out infinite alternate}@keyframes lv-haze{from{transform:translateX(-110px)}to{transform:translateX(110px)}}
.lv-dust{animation:lv-dust 6s linear infinite}@keyframes lv-dust{from{transform:translateY(0);opacity:0}20%{opacity:.9}to{transform:translateY(-130px);opacity:0}}
.lv-wave{animation:lv-wave .62s ease-in-out infinite alternate}@keyframes lv-wave{from{transform:rotate(-24deg)}to{transform:rotate(24deg)}}
.lv-ring{transform-box:fill-box;transform-origin:50% 50%;animation:lv-ring 1.8s ease-out infinite}@keyframes lv-ring{from{transform:scale(.6);opacity:1}to{transform:scale(4.2);opacity:0}}
.lv-note{animation:lv-note 3s ease-out infinite}@keyframes lv-note{from{transform:translate(0,0);opacity:0}15%{opacity:1}to{transform:translate(var(--dx),-120px);opacity:0}}
.lv-fall{animation:lv-fall 3.4s linear infinite}@keyframes lv-fall{from{transform:translateY(-40px) rotate(0)}to{transform:translateY(400px) rotate(540deg)}}
.bs{animation:lv-cam 9s ease-in-out infinite alternate}@keyframes lv-cam{from{transform:scale(1)}to{transform:scale(1.045)}}
.reel-phone.paused .bs,.reel-phone.paused .bs *{animation-play-state:paused!important}
@media(prefers-reduced-motion:reduce){.bs,.bs *{animation:none!important}}`;
  document.head.appendChild(style);

  // floor: footlights chase, the record turns (rotated inside the squashed plane)
  add(part(0), many(12, (i) => `<circle class="lv-chase" style="animation-delay:-${(11 - i) * 0.12}s" cx="${92 + i * 39}" cy="356" r="5.5" fill="#fff3c4"/>`));
  add(part(0).querySelector('.vin'), `<g transform="translate(320 306) scale(1.14 .43)"><g class="lv-spin"><circle r="62" fill="none"/><path d="M0 0L-52 -32A61 61 0 0 1-24 -56ZM0 0L52 32A61 61 0 0 1 24 56Z" fill="#fff" opacity=".22"/><path d="M0-19A19 19 0 0 1 19 0" fill="none" stroke="#2a1d66" stroke-width="4" stroke-linecap="round"/></g></g>`);

  // lights: lamp flares
  add(part(1), LAMP.map((x, i) => `<ellipse class="lv-pulse" style="animation-delay:-${i * 0.3}s" cx="${x}" cy="82" rx="19" ry="7" fill="${COL[i]}" opacity=".8"/><circle cx="${x}" cy="82" r="2.6" fill="#fff"/>`).join(''));

  // screen: dancing equaliser, a sweep and a ticker
  add(part(3), `<defs><clipPath id="lvScr"><rect x="236" y="106" width="168" height="108" rx="3"/></clipPath></defs><g clip-path="url(#lvScr)">`
    + [18, 26, 22, 38, 34, 52, 66].map((h, i) => `<rect class="lv-bar" style="animation-delay:-${(i * 0.17) % 0.8}s;animation-duration:${0.34 + (i % 3) * 0.11}s" x="${258 + i * 19}" y="${198 - h}" width="11" height="${h}" rx="2.5" fill="#4de8c2"/>`).join('')
    + `<rect class="lv-scan" x="236" y="104" width="168" height="5" fill="#bfffea" opacity=".22"/><rect x="236" y="200" width="168" height="14" fill="#05121a"/><text class="lv-tick" x="236" y="210" font-size="9" font-weight="700" fill="#9ff5dd">♪ NEON DREAMS · NEW FAN AT THE DOOR · TIP RECEIVED</text></g>`
    + `<circle class="lv-neon" cx="390" cy="122" r="3.6" fill="#ff5d73"/>`);

  // door: people walk in, the neon stutters
  add(part(2), `<defs><clipPath id="lvDoor"><path d="M577 346V190h13a32 32 0 0 1 32 32v124z"/></clipPath></defs><g clip-path="url(#lvDoor)">`
    + many(2, (i) => `<g class="lv-walk" style="animation-delay:-${i * 2.1}s"><g class="lv-step" fill="#2a0f12"><circle cx="590" cy="272" r="7"/><path d="M579 318c0-28 4-36 11-36s11 8 11 36z"/><path d="M583 316l-3 30h6l4-24 4 24h6l-3-30z"/></g></g>`)
    + `</g><ellipse class="lv-pulse" cx="590" cy="164" rx="34" ry="15" fill="#ffb13b" opacity=".28"/><text class="lv-neon" x="590" y="169" text-anchor="middle" font-size="13" font-weight="800" fill="#fff6d8">OPEN</text>`);

  // merch: the lamp breathes
  add(part(4), `<circle class="lv-pulse" cx="110" cy="268" r="17" fill="#ffd98c" opacity=".35"/>`);

  // crowd: glow sticks and phone lights
  add(part(5), [46, 134, 232, 402, 498, 590].map((x, i) => `<g><g class="lv-wave" style="transform-origin:${x}px 384px;animation-delay:-${i * 0.23}s"><path d="M${x} 384v-44" stroke="${COL[i % 4]}" stroke-width="9" stroke-linecap="round" opacity=".35"/><path d="M${x} 384v-44" stroke="${COL[i % 4]}" stroke-width="3.5" stroke-linecap="round"/></g></g>`).join('')
    + [88, 188, 286, 356, 452, 546].map((x, i) => `<circle class="lv-pulse" style="animation-delay:-${i * 0.4}s;animation-duration:.55s" cx="${x}" cy="${350 + (i % 3) * 9}" r="2.6" fill="#eaf4ff"/>`).join(''));

  // mic: sound rings, notes and confetti for the finale
  add(part(6), many(3, (i) => `<circle class="lv-ring" style="animation-delay:-${i * 0.6}s" cx="320" cy="157" r="17" fill="none" stroke="#fff3c4" stroke-width="1.6"/>`)
    + ['♪', '♫', '♪', '♬', '♫'].map((n, i) => `<text class="lv-note" style="--dx:${(i - 2) * 46}px;animation-delay:-${i * 0.6}s" x="${316 + (i - 2) * 6}" y="168" font-size="${19 + (i % 2) * 6}" fill="${COL[i % 4]}">${n}</text>`).join('')
    + many(28, (i) => `<g class="lv-fall" style="animation-delay:-${(i * 0.37) % 3.4}s;transform-origin:${18 + i * 22}px 0;animation-duration:${2.8 + (i % 5) * 0.4}s"><rect x="${18 + i * 22}" y="0" width="5" height="9" rx="1" fill="${COL[i % 4]}"/></g>`));

  // the air itself: drifting haze and rising dust, always on
  add(svg, `<defs><radialGradient id="lvHz"><stop offset="0" stop-color="#cfc4ff" stop-opacity=".2"/><stop offset="1" stop-color="#cfc4ff" stop-opacity="0"/></radialGradient></defs><g pointer-events="none">`
    + [[180, 300, 0], [420, 270, 4], [310, 322, 7]].map(([x, y, d]) => `<ellipse class="lv-haze" style="animation-delay:-${d}s" cx="${x}" cy="${y}" rx="170" ry="34" fill="url(#lvHz)"/>`).join('')
    + many(26, (i) => `<circle class="lv-dust" style="animation-delay:-${(i * 0.71) % 6}s;animation-duration:${4.5 + (i % 4)}s" cx="${90 + (i * 97) % 470}" cy="${200 + (i * 53) % 140}" r="${1 + (i % 3) * 0.5}" fill="#fff"/>`) + `</g>`);
})();
