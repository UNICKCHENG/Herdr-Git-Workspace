import { div, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Scrollbar } from "gpui-base";
import { theme, closeOverlay, props, layout } from "herdr";

export function icon(name,size=14) {
  const folder=["expand","restore"].includes(name)?"herdr-git-workspace-forge":
    ["up","down","refresh","commit","magic","copy","git"].includes(name)?"herdr-git-workspace-git":"workspace-chrome";
  return svg("mods/"+folder+"/"+name+".svg").size(size).flex_none();
}
export const label = (text,color,size=12) => div().text_size(size).text_color(color).truncate().child(text);
export const gap = () => div().flex_1().min_w(0);
export const close = () => closeOverlay(props().overlay);
export const line = () => div().flex_none().h(1).bg(theme().border);
// Start at the panel's real width so the first frame doesn't reflow.
export function panelWidth(fallback=368) {
  const find=n=>n?.id==="panel"?n:n?.children?.map(find).find(Boolean);
  try {
    const px=Number(find(layout())?.size?.px);
    return px>0?px:fallback;
  } catch { return fallback; } // No layout is shown yet.
}
// Maps keep insertion order, so the first key is the least recently saved.
export function keepRecent(map,key,value,max=8) {
  map.delete(key);map.set(key,value);
  while(map.size>max)map.delete(map.keys().next().value);
}
// Start I/O immediately. Only expose a progress hint if that request is still pending.
export function delayedHint(cx, pending) {
  let visible = false;
  cx.timer.after(150, cx => {
    if (!pending()) return;
    visible = true;
    cx.notify();
  });
  return () => visible;
}
export function button(id,name,glyph,fn,opts={}) {
  const t=theme(), active=!!fn;
  return h_flex().id(id).h(opts.h||28).px(name?9:6).gap(6).rounded(6).items_center().justify_center()
    .text_size(12).flex_none().accessibility_label(opts.hint||name||id)
    .when(!!opts.hint,el=>el.tooltip(opts.hint))
    .when(!!opts.fill,el=>el.bg(active?t.solid:t.raised))
    .when(!!opts.selected,el=>el.bg(t.selected))
    .text_color(!active?t.dim:opts.fill?t.solid_foreground:opts.selected?t.foreground:t.muted)
    .when(active,el=>el.cursor_pointer().hover(s=>opts.fill?s.opacity(0.85):s.bg(t.hover).text_color(t.foreground)).on_click((_e,cx)=>fn(cx)))
    .when(!!glyph,el=>el.child(glyph==="spinner"?icon(glyph).spin(850):icon(glyph)))
    .when(!!name,el=>el.child(name));
}
export const scroll = (id,children,handle) => div().relative().flex_1().min_h(0)
  .child(v_flex().id(id).size_full().overflow_y_scroll().when(!!handle,e=>e.track_scroll(handle)).children(children))
  .child(Scrollbar.vertical(id).when(!!handle,e=>e.mode("hover")).absolute().inset_0());
export const note = (text,err=true) => div().id("feedback").max_h(66).overflow_y_scrollbar().text_size(12)
  .text_color(err?theme().blocked:theme().muted).child(String(text||"").replace(/^Error: /,""));
export const box = (id,title,subtitle) => v_flex().id(id).size_full().p(16).gap(11).bg(theme().popover)
  .text_color(theme().foreground).text_size(13)
  .child(h_flex().gap(10).items_center().flex_none().child(div().font_semibold().child(title))
    .child(label(subtitle,theme().muted).flex_1().min_w(0).text_right())
    .child(button("dismiss","","x",close,{hint:"Close"})));

export function age(sec) {
  const d=Math.max(0, Date.now()/1000-sec);
  return d<60?"now":d<3600?Math.floor(d/60)+"m":d<86400?Math.floor(d/3600)+"h":d<604800?Math.floor(d/86400)+"d":new Date(sec*1000).toISOString().slice(0,10);
}

// Each active lane points at a pending ancestor. Keep a first-parent lane's
// color when it continues, and join an existing lane at shared parents.
export function lanes(rows) {
  let active=[],next=0;
  return rows.map(row=>{
    const before=active.slice();
    let lane=before.findIndex(b=>b.id===row.id);
    if(lane<0) lane=before.length;
    const color=before[lane]?.color??next++;
    active=before.filter(b=>b.id!==row.id);
    const links=[];
    let at=lane;
    for (const [i,id] of row.parents.entries()) {
      if(!active.some(b=>b.id===id)) active.splice(at++,0,{id,color:i===0?color:next++});
    }
    before.forEach((b,i)=>{
      if(i===lane) links.push([i,lane,b.color,"in"]);
      else links.push([i,active.findIndex(a=>a.id===b.id),b.color,"through"]);
    });
    row.parents.forEach(id=>{
      const j=active.findIndex(b=>b.id===id);
      links.push([lane,j,active[j].color,"out"]);
    });
    return {lane,color,links,width:Math.max(before.length,active.length,lane+1)};
  });
}

export function graph(g,span,width,head,t,height) {
  const colors=[t.accent,t.ansi5,t.ansi2,t.ansi3,t.ansi6,t.ansi1], ink=n=>colors[n%colors.length];
  const step=Math.min(14,(width-20)/Math.max(1,span-1)), x=n=>10+step*n;
  const w=20+step*(span-1);
  const view=div().relative().flex_none().h(height).w(w);
  for(const [a,b,color,kind] of g.links) {
    const y1=kind==="out"?height/2:0,y2=kind==="in"?height/2:height;
    const path=PathBuilder.stroke(1.65).move_to(x(a),y1);
    if(a===b) path.line_to(x(b),y2);
    else for(let j=1;j<=12;j++) {
      const u=j/12, blend=u*u*(3-2*u);
      path.line_to(x(a)+(x(b)-x(a))*blend,y1+(y2-y1)*u);
    }
    view.child(globalThis.window.paint_path(path.build(),ink(color)).absolute().top(0).left(0).w(w).h(height));
  }
  const r=head?6:4;
  return view.child(div().absolute().top(height/2-r).left(x(g.lane)-r).size(2*r).rounded_full().bg(ink(g.color))
    .when(head,el=>el.border_2().border_color(t.foreground)));
}
