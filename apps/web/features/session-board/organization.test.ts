// @vitest-environment node
import {it,expect} from "vitest";
import {buildOrganization,leaderMessage,parseDelegationEvents,LEADER_START,LEADER_END,autoCollapseOrganization} from "./organization";
import {DEFAULT_BOARD_STATE,DEFAULT_AGENTS,buildProjectBoard,mergeDetectedProjects,normalizeBoardState} from "./model";

const leader={id:"01a08089-fb23-7d42-bfe5-89a968d8a56a",name:"router · Leader",cwd:"/project"};
const writer={id:"writer",name:"writing · Methods",cwd:"/project"};
it("persists one Router as Leader and keeps every other card in an office",()=>{
  const state=mergeDetectedProjects([leader,writer],DEFAULT_BOARD_STATE,[{id:"project",name:"Project",position:0,roots:["/project"]}]);
  expect(state.projects[0]?.leaderThreadId).toBe(leader.id);
  const board=buildProjectBoard([leader,writer],normalizeBoardState(JSON.parse(JSON.stringify(state))),"/project");
  const org=buildOrganization(board);
  expect(org.leader?.id).toBe(leader.id);
  expect(org.departments.flatMap(office=>office.threads).map(thread=>thread.id)).toEqual([writer.id]);
  const refreshed=mergeDetectedProjects([leader,writer,{...leader,id:"second-router"}],state,[{id:"project",name:"Project",position:0,roots:["/project"]}]);
  expect(refreshed.projects[0]?.leaderThreadId).toBe(leader.id);
});

it("does not silently choose among multiple Routers and preserves a user's selection",()=>{
  const all=[leader,{...leader,id:"second-router"},writer];
  const state=mergeDetectedProjects(all,DEFAULT_BOARD_STATE,[{id:"project",name:"Project",position:0,roots:["/project"]}]);
  expect(state.projects[0]?.leaderThreadId).toBeUndefined();
  state.projects[0]!.leaderThreadId="second-router";
  expect(buildOrganization(buildProjectBoard(all,normalizeBoardState(state),"/project")).leader?.id).toBe("second-router");
});

it("puts bounded, escaped organization rules before the exact user request",()=>{
  const board={project:{id:"/project",name:"Project",agents:DEFAULT_AGENTS,leaderThreadId:leader.id},rows:[{id:"writing",name:"Writing",threads:[{...writer,name:"writing · -->"}]}],unassignedThreads:[]};
  const message=leaderMessage(board,leader,"用户的原始任务\n第二行");
  expect(message.startsWith(LEADER_START)).toBe(true);
  expect(message.endsWith(LEADER_END+"用户的原始任务\n第二行")).toBe(true);
  const metadata=JSON.parse(message.slice(LEADER_START.length,message.indexOf(LEADER_END)));
  expect(metadata.project_root).toBe("/project");
  expect(metadata.offices[0].employees[0].id).toBe(writer.id);
  expect(metadata.instruction).toContain("优先查询并复用");
  expect(message.split("-->")).toHaveLength(2);
  expect(()=>parseDelegationEvents({events:[{id:"bad",kind:"invented"}]})).toThrow();
});

it("has no unassigned office and folds idle cards without overriding manual changes on an unchanged status",()=>{
  const active={...leader,status:"active"};
  const idle={...writer,status:"completed"};
  const state={...DEFAULT_BOARD_STATE,projects:[{id:"/project",name:"Project",agents:DEFAULT_AGENTS,leaderThreadId:leader.id}]};
  const board=buildProjectBoard([active,idle,{id:"legacy",name:"无角色旧会话",cwd:"/project"}],state,"/project");
  expect(buildOrganization(board).departments.some(office=>office.id==="unassigned")).toBe(false);
  const first=autoCollapseOrganization(board,state,new Map());
  expect(first.state.collapsedThreads[writer.id]).toBe("/project");
  expect(first.state.collapsedThreads[leader.id]).toBeUndefined();
  const manual={...first.state,collapsedThreads:{}};
  expect(autoCollapseOrganization(board,manual,first.statuses).state).toBe(manual);
  const review={...first.state,threadReviews:{[writer.id]:{state:"pending" as const,activityAt:0}}};
  expect(autoCollapseOrganization(board,review,first.statuses).state.collapsedThreads[writer.id]).toBeUndefined();
  const idleLeaderBoard=buildProjectBoard([{...leader,status:"completed"},idle],state,"/project");
  const leaderFolded={...state,collapsedThreads:{[leader.id]:"/project"}};
  expect(autoCollapseOrganization(idleLeaderBoard,leaderFolded,new Map([[leader.id,"completed"]])).state.collapsedThreads[leader.id]).toBeUndefined();
});

it("folds an open office only after its last running or pending employee becomes idle",()=>{
  const key="/project::writing";
  const state={...DEFAULT_BOARD_STATE,projects:[{id:"/project",name:"Project",agents:DEFAULT_AGENTS,leaderThreadId:leader.id}],collapsedRows:{[key]:false}};
  const board=(status:string)=>buildProjectBoard([leader,{...writer,status}],state,"/project");
  const running=autoCollapseOrganization(board("active"),state,new Map());
  expect(running.state.collapsedRows[key]).toBe(false);
  const pendingState={...running.state,threadReviews:{[writer.id]:{state:"pending" as const,activityAt:0}}};
  const pending=autoCollapseOrganization(board("completed"),pendingState,running.statuses);
  expect(pending.state.collapsedRows[key]).toBe(false);
  const reviewedState={...pending.state,threadReviews:{[writer.id]:{state:"reviewed" as const,activityAt:0}}};
  const reviewed=autoCollapseOrganization(board("completed"),reviewedState,pending.statuses);
  expect(reviewed.state.collapsedRows[key]).toBe(true);
  const manuallyOpened={...reviewed.state,collapsedRows:{[key]:false}};
  expect(autoCollapseOrganization(board("completed"),manuallyOpened,reviewed.statuses).state).toBe(manuallyOpened);
});
