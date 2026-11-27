import {test,expect} from "@playwright/test";

const leader="01a08089-fb23-7d42-bfe5-89a968d8a56a",employee="01a08089-fb23-7d42-bfe5-89a968d8a56b";
test("one permanent Leader, compact offices, real transfer pulses and direct employee chat",async({page})=>{
  let active=false;
  let events:unknown[]=[];
  const sent:{id:string;text:string}[]=[];
  await page.route("http://127.0.0.1:19514/**",async route=>{
    const request=route.request(),url=new URL(request.url());
    let payload:unknown={};
    switch(url.pathname){
      case "/codex/threads":payload={projects:[{id:"p",name:"Office test",roots:["/office-test"],position:0}],threads:[
        {id:leader,name:"leader · main",cwd:"/office-test",status:"completed"},
        {id:employee,name:"writing · employee",cwd:"/office-test",status:active?"active":"completed"},
      ]};break;
      case "/codex/models":payload={models:[]};break;
      case "/codex/thread-statuses":payload={statuses:{[leader]:"completed",[employee]:active?"active":"completed"},archived_thread_ids:[]};break;
      case "/codex/delegation-events":payload={events};break;
      case "/codex/thread-settings":payload={thread_id:url.searchParams.get("thread_id"),model:"test",reasoning_effort:"high",fast_mode:false};break;
      case "/codex/thread-transcript":payload={thread_id:url.searchParams.get("thread_id"),status:"completed",items:[]};break;
      case "/codex/send-message":sent.push({id:url.searchParams.get("thread_id")!,text:request.postData()!});payload={message_id:"queued",state:"queued",delivery:"client_queue"};break;
    }
    await route.fulfill({json:payload,headers:{"access-control-allow-origin":"http://127.0.0.1:3000"}});
  });
  await page.goto("http://127.0.0.1:3000/session-board");
  const root=page.locator('[data-org-leader]');
  await expect(page.getByLabel("指定 Leader")).toHaveCount(0);
  await expect(root.getByRole("button",{name:"leader · main",exact:true})).toBeVisible();
  await expect(root.getByTitle("折叠卡片")).toBeHidden();
  await expect(page.locator('[data-org-office="router"]')).toHaveCount(0);
  await expect(page.locator('[data-org-office="unassigned"]')).toHaveCount(0);
  await expect(page.locator('[data-org-employee]')).toHaveCount(0);
  await page.screenshot({path:"/private/tmp/card-office-tree-preview.png",fullPage:true});
  await page.locator('[data-org-office="writing"]').click();
  const worker=page.locator(`[data-org-employee="${employee}"]`);
  await expect(worker).toBeVisible();
  await expect(worker.getByTitle("展开卡片")).toBeVisible();
  const leaderBounds=await root.boundingBox(),workerBounds=await worker.boundingBox();
  expect(leaderBounds!.x+leaderBounds!.width).toBeLessThan(workerBounds!.x);
  await worker.getByRole("button",{name:"writing · employee",exact:true}).click();
  const dialog=page.getByRole("dialog");
  await dialog.getByRole("textbox",{name:"发送消息到 Codex"}).fill("员工直接消息");
  await dialog.getByRole("button",{name:"发送",exact:true}).click();
  await expect(dialog.getByRole("textbox",{name:"发送消息到 Codex"})).toHaveValue("");
  expect(sent[0]).toEqual({id:employee,text:"员工直接消息"});
  await page.keyboard.press("Escape");
  await page.locator('[data-org-office="writing"]').click();
  await expect(worker).toHaveCount(0);
  active=true;
  events=[{id:"real-tool-call",source_thread_id:leader,target_thread_id:employee,kind:"dispatch",status:"completed",created_at_ms:Date.now()}];
  await expect(page.locator(`[data-flow-target="${employee}"]`)).toBeAttached({timeout:10000});
  await expect(worker.getByTitle("折叠卡片")).toBeVisible();
  events=[...events,{id:"real-feedback",source_thread_id:leader,target_thread_id:employee,kind:"reply",status:"completed",created_at_ms:Date.now()}];
  await expect(page.locator(`[data-flow-target="${employee}"][style*="reverse"]`)).toBeAttached({timeout:10000});
  await root.getByRole("button",{name:"leader · main",exact:true}).click();
  await page.getByRole("dialog").getByRole("textbox",{name:"发送消息到 Codex"}).fill("安排本次任务");
  await page.getByRole("dialog").getByRole("button",{name:"发送",exact:true}).click();
  await expect(page.getByRole("dialog").getByRole("textbox",{name:"发送消息到 Codex"})).toHaveValue("");
  expect(sent.at(-1)?.id).toBe(leader);
  expect(sent.at(-1)?.text).toContain("session-wall-leader:v1");
  expect(sent.at(-1)?.text.endsWith("安排本次任务")).toBe(true);
});
