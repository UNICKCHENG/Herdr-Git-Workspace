import {View,div} from "gpui-kit";
import {v_flex,h_flex,Input,InputState,ScrollHandle,Scrollbar} from "gpui-base";
import {theme,notify,settings,checking} from "herdr";
import {git} from "./git.js";
import {button,label,icon,line,note,close,delayedHint} from "./ui.js";

const opts=["--no-color","--no-ext-diff","--no-textconv","--no-show-signature","--diff-merges=first-parent","-M"];
export async function manifest(repo,id) {
  const out=await git(repo,["show",...opts,"--format=%b%x00","--raw","--numstat","-z",id,"--"]);
  const fields=out.split("\0"), body=fields[0].trim(), files=[];
  let i=1;
  while(i<fields.length && !fields[i])i++;
  while(i<fields.length && fields[i].trimStart().startsWith(":")) {
    const mark=fields[i++].trim().split(" ").pop()[0];
    const old=mark==="R" || mark==="C"?fields[i++]:null;
    files.push({mark,old,path:fields[i++],add:0,del:0});
  }
  const byName=new Map(files.map(file=>[file.path,file]));
  while(i<fields.length) {
    const record=fields[i++];
    if(!record)continue;
    const [a,d,...parts]=record.split("\t");
    let path=parts.join("\t");
    if(!path){i++;path=fields[i++];}
    const entry=byName.get(path);
    if(entry)Object.assign(entry,{add:Number(a)||0,del:Number(d)||0,binary:a==="-"});
  }
  return {body,files};
}

export async function filePatch(repo,id,f) {
  const text=await git(repo,["show",...opts,"--format=","--patch",id,"--",...(f.old?[f.old]:[]),f.path]);
  return parseDiff(text);
}
export function parseDiff(text) {
  let a=0,b=0,hunk=false,width=0;
  const rows=[];
  for(const line of text.split("\n")) {
    const match=/^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    let left="",right="",kind=line[0];
    if(match){a=Number(match[1]);b=Number(match[2]);hunk=true;kind="@";}
    if(!hunk||!line)continue;
    if(kind==="-"||kind===" ")left=String(a++);
    if(kind==="+"||kind===" ")right=String(b++);
    const content=(kind==="@"?line:line.slice(1)).replace(/\t/g,"    ");
    width=Math.max(width,content.length+(content.match(/[^\x00-\xff]/g)||[]).length);
    rows.push({left,right,kind,content});
  }
  return {rows,width,metadata:text.split("\n").filter(l=>/^(old mode|new mode|rename|similarity|Binary|new file|deleted file)/.test(l)).join("\n")};
}

function totals(t,add,del) {
  return h_flex().flex_none().gap(7).items_center()
    .when(add>0,e=>e.child(label("+"+add,t.ansi2,11.5)))
    .when(del>0,e=>e.child(label("−"+del,t.ansi1,11.5)));
}
// Keep GPUI's wheel, trackpad and drag handling. Only paint a floating thumb.
function thumb(view, content, offset) {
  if(view<24 || content<=view+1)return null;
  const size=Math.min(view-4,Math.max(26,(view-4)*view/content));
  const fraction=Math.max(0,Math.min(1,offset/(content-view)));
  return {start:2+Math.round((view-4-size)*fraction),size:Math.round(size)};
}

// Repaint only the thumb while scrolling, never the diff or file list around it.
// Created on first use because Git parsing also loads this file without a UI.
let Thumb;
const thumbView=()=>Thumb??=class extends View {
  init(mark) { this.mark=mark||{}; }
  update(mark) { this.mark=mark||{}; }
  render() {
    const {vertical,start=0,size=0,wide,shown}=this.mark;
    return div().size_full().relative().child(div().id("thumb").absolute().rounded(4).bg(theme().muted)
      .when(!!vertical,e=>e.right(2).top(start).h(size).w(wide?5:3).transition("width",100))
      .when(!vertical,e=>e.bottom(2).left(start).w(size).h(wide?5:3).transition("height",100))
      .opacity(!shown?0:wide?0.78:0.5).transition("opacity",140));
  }
};

class ReviewScroll {
  // A windowed area mounts only nearby rows, so its parent must follow the offset.
  constructor(cx,windowed=false) {
    this.handle=ScrollHandle.new();
    this.windowed=windowed;
    if(cx?.new) {
      this.thumbs={y:cx.new(thumbView(),{vertical:true})};
      if(windowed)this.thumbs.x=cx.new(thumbView(),{vertical:false});
      this.marks={};
    }
  }
  paint(axis,mark) {
    const view=this.thumbs?.[axis];
    if(!view)return;
    // Keep the last geometry while fading out.
    const old=this.marks[axis], wide=this.edge===axis || this.dragging===axis;
    const next={...old,...mark,vertical:axis==="y",shown:!!mark,wide:mark?wide:!!old?.wide};
    if(old ? ["start","size","wide","shown"].every(k=>old[k]===next[k]) : !mark)return;
    this.marks[axis]=next;
    view.set_props(next);
  }
  reset() {
    this.handle.scroll_to_item(0);
    this.vertical=this.horizontal=null;
    this.edge=this.dragging=null;
    this.until=0;
    this.last=this.rows=null;
    this.atStart=true;
    this.paint("y",null);this.paint("x",null);
  }
  track(cx,interacted=true) {
    if(interacted)this.until=Date.now()+650;
    if(this.timer)return;
    // Read the settled native position after layout, including trackpad inertia.
    const measure=cx=>{
      this.timer=null;
      this.atStart=false;
      const {x,y}=this.handle.offset(), {width,height}=this.handle.viewport_size();
      const content=this.handle.content_size();
      const visible=this.edge || this.dragging || Date.now()<this.until;
      const vertical=visible?thumb(height,content.height,y):null;
      const horizontal=visible?thumb(width,content.width,x):null;
      this.vertical=vertical;
      this.horizontal=horizontal;
      const rows=Math.floor(y/220)+":"+height;
      if(this.thumbs) {
        this.paint("y",vertical);this.paint("x",horizontal);
        if(this.windowed && rows!==this.rows){this.rows=rows;cx.notify();}
      } else {
        const key=JSON.stringify([vertical,horizontal,this.edge,rows]);
        if(key!==this.last){this.last=key;cx.notify();}
      }
      const remaining=this.until-Date.now();
      if(this.dragging || remaining>0) {
        this.timer=cx.timer.after(this.dragging || remaining>480?16:80,measure);
      }
    };
    this.timer=cx.timer.after(12,measure);
  }
  bar(id,axis,t) {
    const vertical=axis==="y", mark=vertical?this.vertical:this.horizontal;
    const wide=this.edge===axis || this.dragging===axis;
    return div().id(id+"-edge-"+axis).absolute().bottom(0).right(0)
      .when(vertical,e=>e.top(0).w(9)).when(!vertical,e=>e.left(0).h(9))
      .on_hover((over,cx)=>{this.edge=over?axis:null;this.track(cx);})
      .on_mouse_down("left",(_e,cx)=>{this.dragging=axis;this.track(cx);})
      .on_window_mouse_up("left",(_e,cx)=>{if(this.dragging===axis){this.dragging=null;this.track(cx);}})
      .when(!!this.thumbs?.[axis],e=>e.child(div().absolute().inset_0().child(this.thumbs[axis])))
      .when(!this.thumbs && !!mark,e=>e.child(div().absolute().rounded(4).bg(t.muted).opacity(wide?0.78:0.5)
        .when(vertical,b=>b.right(2).top(mark.start).w(wide?5:3).h(mark.size))
        .when(!vertical,b=>b.bottom(2).left(mark.start).h(wide?5:3).w(mark.size))))
      .child(div().size_full().opacity(0).child((vertical?Scrollbar.vertical(id):Scrollbar.horizontal(id))
        .mode("always").absolute().inset_0()));
  }
  render(id,children,t,both=false) {
    const area=v_flex().id(id).absolute().inset_0().min_w(0).min_h(0)
      .when(both,e=>e.overflow_scroll()).when(!both,e=>e.overflow_y_scroll())
      .track_scroll(this.handle)
      .on_size_change((_size,cx)=>this.track(cx,false)).children(children);
    return div().id(id+"-wrap").relative().flex_1().min_h(0).min_w(0).overflow_hidden()
      .on_scroll_wheel((_e,cx)=>this.track(cx))
      .child(area).child(this.bar(id,"y",t)).when(both,e=>e.child(this.bar(id,"x",t)));
  }
}

const ROW_HEIGHT=22;
export class PatchPane {
  constructor(area,cx) {
    this.area=area??new ReviewScroll(cx,true);
  }
  // One native viewport owns both axes. Keep the full patch extent even when
  // only a window of lines is mounted, including during a long scrollbar drag.
  diffContent(d,t) {
    const handle=this.area.handle, height=handle.viewport_size().height || 1000;
    const total=d.rows.length*ROW_HEIGHT;
    const y=this.area.atStart?0:Math.max(0,Math.min(handle.offset().y,total-height));
    const start=Math.max(0,Math.floor(y/ROW_HEIGHT)-30);
    const end=Math.min(d.rows.length,Math.ceil((y+height)/ROW_HEIGHT)+30);
    return v_flex().flex_none().w_full().min_w(Math.max(300,Math.min(7000,d.width*8+145)))
      .h(total).pt(start*ROW_HEIGHT).font_family(settings().font_family||"Menlo").text_size(12)
      .children(d.rows.slice(start,end).map(row=>this.diffRow(row,t)));
  }
  diffRow(row,t) {
    const {left,right,kind,content}=row;
    const color=kind==="+"?t.ansi2:kind==="-"?t.ansi1:null;
    if(kind==="@")return div().w_full().px(12).h(ROW_HEIGHT).flex_none().bg(t.raised).text_color(t.muted).truncate().child(content);
    return h_flex().w_full().h(ROW_HEIGHT).items_center().gap(7).flex_none().pr(12)
      .when(!!color,e=>e.bg(color+"18"))
      .child(label(left,t.dim,11).w(42).flex_none().text_right())
      .child(label(right,t.dim,11).w(38).flex_none().text_right())
      .child(div().w(12).flex_none().text_color(color||t.dim).child(kind))
      .child(div().flex_1().min_w(0).truncate().child(content||" "));
  }
  patch(t) {
    // Show the previous file until this one is ready or its progress hint is due.
    if(this.hold && !this.diff && !this.error && !this.diffHint?.())return this.hold.patch(t);
    const f=this.file, d=this.diff;
    if(this.error)return div().p(15).child(note(this.error));
    if(!f && this.loading && !this.filesHint?.())return div();
    if(!f||(this.filtered&&!this.filtered().length))return div().p(15).child(note(this.loading?"Reading files…":this.files.length?"No matching files":"This commit has no file changes.",false));
    const id="patch-"+(this.prefix||"")+f.path;
    const msg=f.binary?"Binary file · no text preview":!d?"Loading diff…":d.rows.length?"":d.metadata||"No text changes.";
    return v_flex().size_full().min_w(0).min_h(0).overflow_hidden()
      .child(h_flex().px(11).h(42).gap(8).flex_none().items_center()
        .child(label(f.path,t.foreground,12).flex_1().min_w(0))
        .child(button("path","","copy",cx=>{cx.write_to_clipboard(f.path);notify({title:"Path copied"});},{hint:"Copy path"})))
      .child(line())
      .when(!!msg && (f.binary || !!d || this.diffHint?.()),e=>e.child(div().p(14).child(note(msg,false))))
      // A tiny first child gives scroll_to_item(0) a target on both axes.
      .when(!msg,e=>e.child(this.area.render(id,[div().w(1).h(0).flex_none(),this.diffContent(d,t)],t,true)));
  }
}
export class Review extends PatchPane {
  constructor(p,cx) {
    super(undefined,cx);
    this.repo=p.repo;this.item=p.item;this.files=[];this.cache=new Map();
    this.fileList=new ReviewScroll(cx);
    this.messageArea=new ReviewScroll(cx);
    this.loading=true;this.focus=cx.focus_handle();
    this.filter=InputState.new({placeholder:"Filter files"});
    this.filter.on("change",(_,cx)=>{
      const files=this.filtered();
      if(files.length&&!files.includes(this.file))this.select(files[0],cx);
      this.fileList.handle.scroll_to_item(0);cx.notify();
    });
    if(checking())return;
    this.focus.focus();
    this.filesHint=delayedHint(cx,()=>this.loading);
    cx.spawn(async cx=>{
      try{
        Object.assign(this,await manifest(p.repo,p.item.id));
        if(this.files.length)this.select(this.files[0],cx);
      }catch(e){this.error=String(e);}
      finally{this.loading=false;cx.notify();}
    });
  }
  filtered() {
    const q=this.filter.value().trim().toLowerCase();
    return q?this.files.filter(f=>(f.path+" "+(f.old||"")).toLowerCase().includes(q)):this.files;
  }
  select(f,cx) {
    if(this.file!==f)this.area.reset();
    this.file=f;this.error=null;
    this.diff=this.cache.get(f.path);
    if(!this.diff && !f.binary)this.diffHint=delayedHint(cx,()=>this.file===f && !this.diff && !this.error);
    if(!this.diff && !f.binary)cx.spawn(async cx=>{
      try {
        const data=await filePatch(this.repo,this.item.id,f);
        if(this.cache.size>=10)this.cache.delete(this.cache.keys().next().value);
        this.cache.set(f.path,data);
        if(this.file===f)this.diff=data;
      }catch(e){if(this.file===f)this.error=String(e);}
      cx.notify();
    });
    cx.notify();
  }
  fileRow(f,t) {
    const name=f.path.split("/").pop(), dir=f.old?"from "+f.old:f.path.slice(0,-name.length-1);
    const tone=f.mark==="A"?t.ansi2:f.mark==="D"?t.ansi1:f.mark==="R"?t.accent:t.blocked;
    return h_flex().id("review-"+f.path).h(dir?45:34).flex_none().items_center().px(8).gap(8)
      .rounded(6).cursor_pointer().tooltip((f.old?f.old+" → ":"")+f.path)
      .when(f===this.file,e=>e.bg(t.selected)).when(f!==this.file,e=>e.hover(s=>s.bg(t.hover)))
      .on_click((_e,cx)=>this.select(f,cx))
      .child(label(f.mark,tone,11).font_medium().w(13).flex_none())
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(label(name,t.foreground,12.5).font_medium())
        .when(!!dir,e=>e.child(label(dir,t.dim,11))))
      .child(f.binary?label("Binary",t.dim,11):totals(t,f.add,f.del));
  }
  render() {
    const t=theme(),c=this.item,all=this.files,files=this.filtered();
    const n=files.length,idx=files.indexOf(this.file);
    const move=(delta,cx)=>{const i=idx+delta;if(files[i]){this.select(files[i],cx);this.fileList.handle.scroll_to_item(i);}};
    return v_flex().id("commit-review").size_full().min_h(0).min_w(0).overflow_hidden().text_size(13).text_color(t.foreground).bg(t.popover).track_focus(this.focus)
      .on_key_down((e,cx)=>{if(e.key==="up"||e.key==="down"){cx.stop_propagation();move(e.key==="up"?-1:1,cx);}})
      .child(v_flex().flex_none().px(18).py(14).gap(6)
        .child(h_flex().gap(10).items_center()
          .child(label(c.title||"(no subject)",t.foreground,15).font_semibold().flex_1().min_w(0))
          .child(button("sha",c.id.slice(0,8),"copy",cx=>{cx.write_to_clipboard(c.id);notify({title:"Commit hash copied"});},{hint:"Copy commit hash"}))
          .child(button("close","","x",close,{hint:"Close"})))
        .child(h_flex().gap(10).items_center().child(label(c.author,t.muted))
          .child(label(new Date(c.time*1000).toLocaleString(),t.dim,11.5))
          .when(c.parents.length>1,e=>e.child(label("Merge · first parent",t.accent,11.5)))
          .child(label((this.repo.on||"Local")+" · "+this.repo.root.split("/").pop(),t.dim,11.5).flex_1().min_w(0).text_right()))
        .when(!!this.body,e=>e.child(v_flex().h(Math.min(76,20*this.body.split("\n").length)).flex_none()
          .child(this.messageArea.render("commit-body",[div().flex_none().w_full().pr(10).text_color(t.muted).text_size(12).child(this.body)],t)))))
      .child(line())
      .child(h_flex().flex_1().min_h(0).overflow_hidden().items_start()
        .child(v_flex().w(310).h_full().flex_none().min_h(0).overflow_hidden().border_r(1).border_color(t.border)
          .child(h_flex().px(14).h(42).gap(8).flex_none().items_center()
            .child(label("Files changed",t.foreground,12.5).font_medium())
            .child(label(n===all.length?String(n):n+"/"+all.length,t.dim).flex_1())
            .child(totals(t,all.reduce((v,f)=>v+f.add,0),all.reduce((v,f)=>v+f.del,0))))
          .child(div().px(11).pb(8).child(Input.new(this.filter).h(29).px(9).rounded(6).border_1().border_color(t.input)
            .bg(t.background).items_center().text_size(12).text_color(t.foreground)))
          .child(this.fileList.render("files-changed",files.map(f=>this.fileRow(f,t).mx(6)),t))
          .child(h_flex().h(38).px(10).items_center().flex_none().border_t(1).border_color(t.border)
            .child(label(n?(idx+1)+" of "+n:"",t.dim,11.5).flex_1())
            .child(button("prev","","up",idx>0?cx=>move(-1,cx):null,{hint:"Previous file"}))
            .child(button("next","","down",idx+1<n?cx=>move(1,cx):null,{hint:"Next file"}))))
        .child(div().min_w(0).flex_1().h_full().relative().overflow_hidden().bg(t.background)
          .child(div().absolute().inset_0().child(this.patch(t)))));
  }
}
