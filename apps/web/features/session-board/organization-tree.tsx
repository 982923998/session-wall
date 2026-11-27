"use client";

import {useEffect,useRef,useState,type ReactNode} from "react";
import {Crown,Building2,ChevronDown,ChevronRight} from "lucide-react";
import type {CodexThread} from "./model";
import type {DelegationEvent} from "./organization";
import {parseDelegationEvents} from "./organization";

type Department={id:string;name:string;threads:CodexThread[]};
type Edge={key:string;path:string;threadId?:string;officeId:string};

export function OrganizationTree({leader,departments,candidates,allThreads,renderCard,onLeaderChange,onEvents,collapsed,onToggle,query,isWorking}: {
  leader?:CodexThread;departments:Department[];candidates:CodexThread[];allThreads:CodexThread[];
  renderCard:(thread:CodexThread)=>ReactNode;onLeaderChange:(id:string)=>void;
  onEvents:()=>void;collapsed:(id:string)=>boolean;onToggle:(id:string)=>void;query:string;
  isWorking:(thread:CodexThread)=>boolean;
}){
  const rootRef=useRef<HTMLDivElement>(null);
  const seen=useRef<Map<string,string>>(new Map());
  const refreshRef=useRef(onEvents);refreshRef.current=onEvents;
  const [edges,setEdges]=useState<Edge[]>([]);
  const [events,setEvents]=useState<DelegationEvent[]>([]);
  const [flow,setFlow]=useState<DelegationEvent[]>([]);
  const [error,setError]=useState("");
  const revision=JSON.stringify(departments.map(department=>[department.id,collapsed(department.id),department.threads.map(thread=>[thread.id,thread.name,isWorking(thread)])]))+query+leader?.id;

  useEffect(()=>{
    const root=rootRef.current;if(!root)return;
    function measure(){
      if(!root)return;
      const bounds=root.getBoundingClientRect();
      const point=(element:Element,right:boolean)=>{const r=element.getBoundingClientRect();return {x:r.left-bounds.left+(right?r.width:0),y:r.top-bounds.top+r.height/2};};
      const leader=root.querySelector('[data-org-leader]');
      const next:Edge[]=[];
      if(leader)for(const office of root.querySelectorAll('[data-org-office]')){
        const officeId=office.getAttribute('data-org-office')!;
        const a=point(leader,true),b=point(office,false);
        const branch=`M ${a.x} ${a.y} C ${a.x+45} ${a.y}, ${b.x-45} ${b.y}, ${b.x} ${b.y}`;
        next.push({key:officeId,path:branch,officeId});
        const from=point(office,true);
        for(const worker of root.querySelectorAll('[data-org-employee]'))if(worker.getAttribute('data-office-id')===officeId){
          const to=point(worker,false);
          next.push({key:worker.getAttribute('data-org-employee')!,threadId:worker.getAttribute('data-org-employee')!,officeId,
            path:`M ${from.x} ${from.y} C ${from.x+20} ${from.y}, ${to.x-20} ${to.y}, ${to.x} ${to.y}`});
        }
      }
      setEdges(next);
    }
    const observer=new ResizeObserver(measure);
    observer.observe(root);
    root.querySelectorAll('[data-org-leader],[data-org-office],[data-org-employee]').forEach(node=>observer.observe(node));
    measure();
    return()=>observer.disconnect();
  },[revision]);

  useEffect(()=>{
    setEvents([]);setFlow([]);setError("");seen.current=new Map();
    if(!leader||leader.unavailable)return;
    const id=leader.id;let cancelled=false,timer=0,expiry=0,initialized=false;
    let lastRefresh=0;
    async function poll(){
      try{
        const response=await fetch(`http://127.0.0.1:19514/codex/delegation-events?thread_id=${encodeURIComponent(id)}`,{cache:"no-store"});
        if(!response.ok)throw new Error("通信记录暂不可用，正在重试");
        const next=parseDelegationEvents(await response.json());if(cancelled)return;
        const changed=next.filter(event=>seen.current.get(event.id)!==`${event.status}:${event.target_thread_id}`);
        for(const event of next)seen.current.set(event.id,`${event.status}:${event.target_thread_id}`);
        setEvents(current=>JSON.stringify(current)===JSON.stringify(next)?current:next);setError("");
        const fresh=initialized?changed:next.filter(event=>event.status==="inProgress"&&Date.now()-event.created_at_ms<120000);
        if(fresh.length){
          setFlow(fresh);window.clearTimeout(expiry);expiry=window.setTimeout(()=>setFlow([]),6000);
          if(Date.now()-lastRefresh>5000){lastRefresh=Date.now();refreshRef.current();}
        }
        if(next.some(event=>event.kind==="create"&&event.status==="pending"&&Date.now()-event.created_at_ms<120000)&&Date.now()-lastRefresh>10000){lastRefresh=Date.now();refreshRef.current();}
        initialized=true;
      }catch(cause){if(!cancelled)setError(cause instanceof Error?cause.message:String(cause));}
      if(!cancelled)timer=window.setTimeout(()=>void poll(),3000);
    }
    void poll();
    return()=>{cancelled=true;window.clearTimeout(timer);window.clearTimeout(expiry);};
  },[leader?.id,leader?.unavailable]);

  const active=flow.flatMap(transfer=>{
    const office=departments.find(department=>department.threads.some(thread=>thread.id===transfer.target_thread_id));
    const branch=edges.find(item=>item.key===office?.id);
    if(!branch)return [];
    const employee=edges.find(item=>item.threadId===transfer.target_thread_id);
    return [{key:transfer.id,threadId:transfer.target_thread_id,path:`${branch.path} ${employee?.path||""}`,event:transfer}];
  });
  const visible=(thread:CodexThread)=>!query||[thread.name,thread.preview,thread.cwd,thread.branch].join(" ").toLocaleLowerCase().includes(query);
  return <section aria-label="项目组织树" className="overflow-x-auto rounded-xl border border-surface-border bg-surface-hover/20 p-5">
    <style>{`[data-org-leader] button[title="折叠会话"],[data-org-leader] button[title="折叠卡片"]{display:none} @keyframes office-transfer{to{stroke-dashoffset:-100}} @media(prefers-reduced-motion:reduce){.office-transfer{animation:none!important}}`}</style>
    <div className="mb-4 text-caption text-muted-foreground">Leader 负责分派与汇总；每张员工卡片仍可直接聊天。连线仅在读取到实际通信时传导。</div>
    <div ref={rootRef} className="relative flex min-w-[900px] items-start gap-24">
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        {edges.map(edge=><path key={edge.key} d={edge.path} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-surface-border"/>)}
        {active.map(edge=><path key={`${edge.key}-${edge.event.id}-${edge.event.status}`} data-flow-target={edge.threadId} d={edge.path} fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="5 12"
          className={`office-transfer ${edge.event.status==="failed"?"text-destructive":"text-brand"}`} style={{animation:edge.event.status==="failed"?"none":"office-transfer 1.4s linear 4",animationDirection:edge.event.kind==="reply"?"reverse":"normal"}}/>) }
      </svg>
      <div className="relative z-[1] w-60 shrink-0 space-y-3 pt-7">
        <div className="flex items-center gap-2 font-semibold"><Crown className="size-4 text-brand"/>Leader</div>
        <select aria-label="指定 Leader" value={leader?.id||""} onChange={event=>onLeaderChange(event.target.value)} className="w-full rounded-md border border-input bg-background px-2 py-1 text-caption">
          <option value="" disabled>请选择一个 Leader</option>
          {candidates.map(thread=><option key={thread.id} value={thread.id}>{thread.name||thread.id} · {thread.id.slice(-6)}</option>)}
        </select>
        <div data-org-leader className="w-fit">{leader?renderCard(leader):<div className="w-52 rounded-lg border border-dashed border-surface-border bg-background p-4 text-caption text-muted-foreground">指定唯一的 Leader 后，即可从这里统一安排工作。</div>}</div>
        <p className="text-micro leading-5 text-muted-foreground">Leader 消息会附带本项目组织规则与员工名单，优先复用员工，需要时按原生工具创建新员工。</p>
      </div>
      <div className="relative z-[1] min-w-0 flex-1 space-y-3">
        {departments.map(department=>{
          const employees=department.threads.filter(visible);
          const shown=employees.filter(thread=>query||!collapsed(department.id)||isWorking(thread));
          const busy=department.threads.filter(isWorking).length;
          return <div key={department.id} className="flex min-h-16 items-center gap-10">
            <button data-org-office={department.id} type="button" aria-expanded={!collapsed(department.id)} onClick={()=>onToggle(department.id)} className="flex w-56 shrink-0 items-center gap-2 rounded-xl border border-surface-border bg-surface-raised p-3 text-left text-caption shadow-xs">
              <Building2 className="size-4 shrink-0 text-brand"/><span className="flex-1">{department.name}<span className="mt-1 block text-micro text-muted-foreground">{department.threads.length} 位员工{busy?` · ${busy} 位工作中/待审阅`:""}</span></span>{collapsed(department.id)?<ChevronRight className="size-4"/>:<ChevronDown className="size-4"/>}
            </button>
            <div className="flex min-w-56 flex-1 flex-wrap items-center gap-3">{shown.map(thread=><div key={thread.id} data-org-employee={thread.id} data-office-id={department.id} className="w-fit">{renderCard(thread)}</div>)}{employees.length>shown.length?<button type="button" onClick={()=>onToggle(department.id)} className="rounded-lg border border-dashed border-surface-border px-3 py-2 text-caption text-muted-foreground hover:text-foreground">展开 {employees.length-shown.length} 位空闲员工</button>:null}</div>
          </div>;
        })}
      </div>
    </div>
    <div role="status" aria-live="polite" className="mt-5 border-t border-surface-border pt-3 text-caption text-muted-foreground">
      {error||(!events.length?"尚无 Leader 通信记录":events.slice(0,3).map(event=>`${event.kind==="dispatch"?"派发":event.kind==="create"?"创建请求":"状态/结果回传"} · ${event.status} · ${new Date(event.created_at_ms).toLocaleTimeString("zh-CN")}`).join(" ｜ "))}
    </div>
    <details className="mt-4 border-t border-surface-border pt-3">
      <summary className="cursor-pointer text-caption text-muted-foreground">其他会话入口（{allThreads.filter(thread=>thread.id!==leader?.id).length}）</summary>
      <div className="mt-3 flex flex-wrap gap-3">{allThreads.filter(thread=>thread.id!==leader?.id&&visible(thread)).map(thread=><div key={thread.id}>{renderCard(thread)}</div>)}</div>
    </details>
  </section>;
}
