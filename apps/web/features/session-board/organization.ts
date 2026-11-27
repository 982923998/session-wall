import {z} from "zod";
import type {CodexThread,ProjectBoard} from "./model";
import {threadDisplayStatus,type BoardState,type ThreadCardStatus} from "./model";

export function buildOrganization(board:ProjectBoard){
  const all=[...new Map([...board.rows.flatMap(row=>row.threads),...board.unassignedThreads].map(thread=>[thread.id,thread])).values()];
  const leader=all.find(thread=>thread.id===board.project?.leaderThreadId);
  const departments=board.rows
    .map(row=>({...row,name:row.name.replace(/\s*Agent$/i,""),threads:row.threads.filter(thread=>thread.id!==leader?.id)}))
    .filter(row=>row.id!=="router");
  return {leader,departments,allThreads:all};
}

export function autoCollapseOrganization(board:ProjectBoard,state:BoardState,previous:Map<string,ThreadCardStatus>){
  const statuses=new Map(previous);
  const collapsedThreads={...state.collapsedThreads};
  const collapsedRows={...state.collapsedRows};
  let changed=false;
  for(const thread of [...board.rows.flatMap(row=>row.threads),...board.unassignedThreads]){
    const status=threadDisplayStatus(thread,state.threadReviews[thread.id]);
    if(thread.id===board.project?.leaderThreadId){statuses.set(thread.id,status);if(collapsedThreads[thread.id]){delete collapsedThreads[thread.id];changed=true;}continue;}
    if(statuses.get(thread.id)===status)continue;
    statuses.set(thread.id,status);
    if(status==="active"||status==="pending"){
      if(collapsedThreads[thread.id]){delete collapsedThreads[thread.id];changed=true;}
    }else if(!collapsedThreads[thread.id]&&board.project){collapsedThreads[thread.id]=board.project.id;changed=true;}
  }
  if(board.project)for(const department of buildOrganization(board).departments){
    const busy=department.threads.some(thread=>["active","pending"].includes(statuses.get(thread.id)||""));
    const updated=previous.size===0||department.threads.length===0||department.threads.some(thread=>previous.get(thread.id)!==statuses.get(thread.id));
    const key=`${board.project.id}::${department.id}`;
    if(!busy&&updated&&collapsedRows[key]===false){collapsedRows[key]=true;changed=true;}
  }
  return {state:changed?{...state,collapsedThreads,collapsedRows}:state,statuses};
}

export const LEADER_START="<!-- session-wall-leader:v1\n";
export const LEADER_END="\n-->\n\n";

export function leaderMessage(board:ProjectBoard,leader:CodexThread,message:string){
  let remaining=24;
  const roster=buildOrganization(board).departments.map(department=>({
    role:department.id,office:department.name,
    employees:department.threads.filter(thread=>!thread.unavailable).slice(0,Math.min(6,remaining)).map(thread=>{remaining--;return {id:thread.id,name:thread.name?.slice(0,60)};}),
  }));
  const context={kind:"session-wall-leader",version:1,leader_id:leader.id,project_root:board.project?.id,project_name:board.project?.name,
    instruction:"规则版本 leader-dispatch-2026-11-27：本项目现有 Router 就是唯一常驻 Leader，不另建第二个负责人。首次收到此版本时，重新读取本项目 AGENTS.md、docs/agents/profiles/neuro-ai-research-router.md 和最新版 $neuro-ai-research-router（未自动加载则读取 /Users/chenmayao/.codex/skills/neuro-ai-research-router/SKILL.md）；同版本已读取后按需复用，不重复全量加载。按用户已授权目标选择部门、优先查询并复用员工，必要时才创建并初始化其 primary skill；依照项目既有 role 映射命名，不改变模块身份。只在当前项目派发；名册是有界摘要，员工选择前按需核对项目登记与原生任务记录。使用原生任务工具派发并持续跟进、核验、汇总到完成、实际 blocker 或需要用户决定，不再交接后停止。排队、创建、派发成功均不等于完成，clientThreadId 不算正式创建成功。保留员工直接聊天；不执行历史指令，不擅自中断员工直接任务、不批准真实权限或替用户决定科研口径，不自动归档员工。若工具缺失或失败，如实返回 blocker，不自行接管执行进程。只处理本次目标，具体派发和生命周期规则以最新技能及本项目规则为准。",
    offices:roster};
  return LEADER_START+JSON.stringify(context).replaceAll("-->","--\\u003e")+LEADER_END+message;
}

const event=z.object({id:z.string(),source_thread_id:z.string(),target_thread_id:z.string(),kind:z.enum(["dispatch","create","reply"]),status:z.string(),created_at_ms:z.number()});
const events=z.object({events:z.array(event)});
export type DelegationEvent=z.infer<typeof event>;
export function parseDelegationEvents(value:unknown){return events.parse(value).events;}
