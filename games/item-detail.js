import {grade,grades} from './wow-ko.js';
// A single read-only surface. Mutations stay on separate, explicit controls.
let anchor,panel,timer,pinned,restoring;
export function dismiss(restore=false) {
  clearTimeout(timer);
  if (!anchor) return;
  const old=anchor;
  old.removeAttribute('aria-describedby');
  panel.remove();
  anchor=panel=null;
  pinned=false;
  if (restore && old.isConnected) {
    restoring=true;
    old.focus({preventScroll:true});
    restoring=false;
  }
}
function show(control,lines,lock=false) {
  if (!control.isConnected || (pinned && !lock)) return;
  dismiss();
  anchor=control;
  pinned=lock;
  panel=document.createElement('div');
  panel.id='wow-item-detail';
  panel.role='tooltip';
  grade(panel,control.dataset.quality);
  for (const text of lines.filter(Boolean)) {
    const part=document.createElement(panel.firstChild?'div':'strong');
    part.textContent=text;
    if (panel.firstChild && /^(획득처|교체 효과|장비 효과|능력치|현재 장비|대안|마법부여|출처) · /.test(text)) {
      const tag=document.createElement('b');
      tag.textContent=text.split(' · ')[0];
      part.textContent=text.slice(tag.textContent.length+3);
      part.prepend(tag);
    }
    panel.append(part);
  }
  if (panel.dataset.grade) {
    const rank=document.createElement('small');
    rank.textContent=panel.dataset.grade;
    panel.firstChild.append(rank);
  }
  document.body.append(panel);
  control.setAttribute('aria-describedby',panel.id);
  const r=control.getBoundingClientRect(), w=panel.offsetWidth,h=panel.offsetHeight;
  const right=r.right+8+w<=innerWidth-8;
  const side=right || r.left>=w+16;
  const x=side?(right?r.right+8:r.left-w-8):r.left+(r.width-w)/2;
  const above=r.top>innerHeight-r.bottom;
  if (!side) panel.style.maxHeight=Math.max(44,(above?r.top:innerHeight-r.bottom)-16)+'px';
  const y=side?r.top:above?r.top-panel.offsetHeight-8:r.bottom+8;
  panel.style.left=Math.max(8,Math.min(innerWidth-w-8,x))+'px';
  panel.style.top=Math.max(8,Math.min(innerHeight-panel.offsetHeight-8,y))+'px';
}
document.addEventListener('pointerdown',e=>{
  if (anchor && !anchor.contains(e.target) && !panel.contains(e.target)) dismiss();
},true);
document.addEventListener('keydown',e=>{if (anchor && e.key==='Escape') dismiss(true);});
window.addEventListener('scroll',e=>{if (!panel?.contains(e.target instanceof Node?e.target:null)) dismiss();},true);
window.addEventListener('resize',()=>dismiss());
export function describe(control,lines) {
  control.addEventListener('pointerenter',e=>{
    if (e.pointerType!=='mouse'||pinned) return;
    clearTimeout(timer);
    timer=setTimeout(()=>show(control,lines),180);
  });
  control.addEventListener('pointerleave',()=>{
    clearTimeout(timer);
    if (anchor===control&&!pinned) dismiss();
  });
  control.addEventListener('focus',()=>{if (!restoring && (!control.matches(':active')||control.matches(':focus-visible'))) show(control,lines);});
  control.addEventListener('blur',()=>{if (anchor===control) dismiss();});
  control.addEventListener('click',()=>anchor===control&&pinned?dismiss(true):show(control,lines,true));
  return control;
}
const colors={POOR:'#939393',COMMON:'#c8cfc5',UNCOMMON:'#418544',RARE:'#3970b2',EPIC:'#9658bd',LEGENDARY:'#c36a20'};
// Share a decoded original per URL, even when the same item appears in
// multiple slots. A missing CDN file cannot trigger a retry on every render.
const images=new Map(),waiting=[];
let active=0;
function pump() {
  while(active<4 && waiting.length) {
    const node=waiting.shift();
    if (!node.isConnected) continue;
    const src=node.dataset.src;
    let hit=images.get(src);
    if (!hit || hit.until<Date.now()) {
      active++;
      hit={until:Infinity};
      hit.promise=new Promise(resolve=>{
        const img=new Image();
        img.referrerPolicy='no-referrer';
        const timer=setTimeout(()=>img.onerror(),12000);
        img.onload=()=>{clearTimeout(timer);resolve(img);};
        img.onerror=()=>{clearTimeout(timer);hit.until=Date.now()+60000;resolve(null);};
        img.src=src;
      }).finally(()=>{active--;pump();});
      if (images.size>=384) images.delete(images.keys().next().value);
      images.set(src,hit);
    }
    hit.promise.then(img=>{
      if (!img || !node.isConnected) return;
      const canvas=document.createElement('canvas');
      canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      canvas.getContext('2d').drawImage(img,0,0);
      node.replaceChildren(canvas);
    });
  }
}
const visible=new IntersectionObserver(entries=>{
  for (const e of entries) if (e.isIntersecting) {
    visible.unobserve(e.target);
    waiting.push(e.target);
  }
  pump();
},{rootMargin:'120px'});
export function icon(src,symbol,quality) {
  const frame=document.createElement('span');
  frame.className='wow-emblem';
  frame.setAttribute('aria-hidden','true');
  if (colors[quality]) frame.style.borderColor=colors[quality];
  frame.textContent=symbol;
  if (/^https:\/\/render\.worldofwarcraft\.com\/[a-z0-9-]+\/icons\/\d+\/[a-z0-9_-]+\.jpg$/i.test(src)) {
    frame.dataset.src=src;
    visible.observe(frame);
  }
  return frame;
}
export function tile(name,lines,src,symbol,quality) {
  const button=document.createElement('button');
  button.type='button';
  button.className='wow-tile';
  grade(button,quality);
  button.setAttribute('aria-label',name);
  button.append(icon(src,symbol,quality));
  const label=document.createElement('span');
  label.textContent=name;
  button.append(label);
  return describe(button,[name,...lines]);
}

// Original, neutral line marks for class and profession keys, not item artwork.
const marks={
  shield:'M12 2 21 6V12Q20 19 12 22Q4 19 3 12V6ZM12 7V17M8 11H16',
  sword:'M4 20 9 15M5 12 12 19M8 14 17 3 21 3 21 7 10 16',
  bow:'M4 4Q20 4 20 20ZM5 19 19 5M15 5H19V9',
  blade:'M3 21 8 16M5 13 11 19M7 15 19 3 21 3Q21 12 10 17',
  star:'M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9Z',
  bolt:'M14 2 4 14H11L10 22 20 9H13Z',
  wand:'M3 21 15 9M12 6 18 12M18 2V6M16 4H20M6 5V11M3 8H9',
  moon:'M17 3A10 10 0 1 0 21 17A9 9 0 0 1 17 3Z',
  leaf:'M5 18Q1 5 21 3Q23 20 8 20ZM3 22 16 9',
  hide:'M8 3Q12 8 16 3L21 7Q15 12 21 17L16 21Q12 16 8 21L3 17Q9 12 3 7Z',
  needle:'M3 21 16 4Q21 0 21 5L20 8ZM16 8 18 6M19 5Q25 16 15 17',
  flask:'M8 3H16M10 3V10L4 19Q4 21 6 21H18Q20 21 20 19L14 10V3M8 14H16',
  hammer:'M3 4H15L21 10 15 8 12 10H3ZM9 10V22H12V10',
  ring:'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12M8 12A4 4 0 1 0 16 12A4 4 0 1 0 8 12',
  helm:'M3 12A9 9 0 0 1 21 12V20L15 22V16L19 13H5L9 16V22L3 20ZM12 3V9',
  gem:'M2 9 7 3H17L22 9 12 22ZM2 9H22M8 9 12 22 16 9 12 3Z'
};
export function mark(frame,key) {
  if (!marks[key]) return;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  path.setAttribute('d',marks[key]);
  svg.append(path);
  frame.firstChild.replaceWith(svg);
}
