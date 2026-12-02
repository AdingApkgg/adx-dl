import assert from "node:assert/strict";

// 嵌入现有 UI 验收组：只改当前浏览器的外观偏好及未提交输入，不写业务数据。
export async function exerciseMotion({page,origin,authenticated=false}){
 const url=path=>new URL(path,origin).href;
 const visit=async path=>{const response=await page.goto(url(path));assert.equal(response.status(),200,path);await page.locator("main h1").first().waitFor();};
 // 诊断包装：保留原 waitForFunction 与默认超时，失败时先给出唯一label与安全状态。
 async function waitForMotion(label,predicate,arg){
  const snapshot=async()=>{
   try{return await page.evaluate(()=>{
    const transform=el=>el?getComputedStyle(el).transform:"absent";
    const route=document.querySelector('[data-community-motion="route"]');
    return JSON.stringify({path:location.pathname,visibility:document.visibilityState,motion:document.documentElement.dataset.motion??null,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches,route:transform(route),opacity:route?getComputedStyle(route).opacity:"absent",routeIsCurrent:window.__motionRoute===route,observed:window.__motionObserved??null,cover:transform(document.querySelector('.community-chart-card [data-cover-fit="contain"]'))});
   });}catch(error){return "STATE_UNAVAILABLE "+error.message;}
  };
  try{return await page.waitForFunction(predicate,arg);}
  catch(error){throw new Error(`MOTION_WAIT_TIMEOUT ${label} ${await snapshot()} :: ${error.message}`);}
 }
 await page.setViewportSize({width:1280,height:900});await visit("/en/charts");
 const stored=await page.evaluate(()=>localStorage.getItem("adx-reduce-motion"));
 const originalMode=stored==="on"?"on":stored==="off"||stored==="1"?"off":"system";
 const labels={on:/^Motion on/,off:/^Reduce motion/,system:/^Follow system/};
 async function observeEntry(){
  await page.evaluate(()=>{
   window.__motionObserver?.disconnect();window.__motionObserved=false;
   const root=document.querySelector('[data-community-motion="route"]');let frame;
   // 同时观察WAAPI与JS驱动的实际样式，不依赖style属性是否被逐帧改写。
   const sample=()=>{const style=getComputedStyle(root),matrix=new DOMMatrixReadOnly(style.transform);if(Number(style.opacity)<0.999||Math.abs(matrix.m42)>0.01)window.__motionObserved=true;else frame=requestAnimationFrame(sample);};
   window.__motionObserver={disconnect:()=>cancelAnimationFrame(frame)};frame=requestAnimationFrame(sample);
  });
 }
 async function assertSettled(label){
  await waitForMotion(`SETTLED_${label}`,()=>{const el=document.querySelector('[data-community-motion="route"]'),style=getComputedStyle(el);return Number(style.opacity)>0.999&&Math.abs(new DOMMatrixReadOnly(style.transform).m42)<0.01;});
  const frames=await page.locator('[data-community-motion="route"]').evaluate(async el=>{const values=[];for(let i=0;i<4;i++){await new Promise(requestAnimationFrame);const style=getComputedStyle(el);values.push({opacity:Number(style.opacity),y:new DOMMatrixReadOnly(style.transform).m42});}return values;});
  assert.ok(frames.every(frame=>frame.opacity>0.999&&Math.abs(frame.y)<0.01),label);
 }
 async function choose(mode){
  await page.getByRole("button",{name:"Open settings",exact:true}).filter({visible:true}).click();
  const settings=page.getByRole("dialog",{name:"Settings",exact:true});await settings.waitFor();
  // “Follow system”也出现在主题设置里，用动画组选项的独有说明限定。
  const button=mode==="system"?settings.getByRole("button",{name:/^Follow system Follow your device/}):settings.getByRole("button",{name:labels[mode]});
  await button.click();await waitForMotion(`MODE_${mode.toUpperCase()}`,value=>document.documentElement.dataset.motion===value,mode);
  assert.equal(await button.getAttribute("aria-pressed"),"true");
  await settings.getByRole("button",{name:"Close settings",exact:true}).click();await settings.waitFor({state:"hidden"});
 }
 async function assertStaticGeometry(target,label){
  const stable=await target.evaluate(async el=>{
   for(let frame=0;frame<4;frame++){
    await new Promise(requestAnimationFrame);
    const style=getComputedStyle(el);
    if(!new DOMMatrixReadOnly(style.transform).isIdentity||style.translate!=="none"||style.scale!=="none")return false;
   }
   return true;
  });
  assert.equal(stable,true,label);
 }
 let primaryFailed=false,primary;
 try{
  await page.emulateMedia({reducedMotion:"reduce"});await choose("system");
  const card=page.locator(".community-chart-card").first(),cover=card.locator('[data-cover-fit="contain"]');
  await cover.hover();
  await assertStaticGeometry(card,"SYSTEM_REDUCED_CARD_STATIC");
  await choose("on");await cover.hover();
  await assertStaticGeometry(card,"M2_CARD_HOVER_STAYS_STATIC");
  await assertStaticGeometry(cover,"M2_COVER_HOVER_STAYS_STATIC");
  assert.equal(await cover.evaluate(el=>{const img=el.querySelector("img");return !img||getComputedStyle(img).objectFit==="contain";}),true,"COVER_RETAINS_ORIGINAL_PROPORTIONS");
  const settingsTrigger=page.getByRole("button",{name:"Open settings",exact:true}).filter({visible:true});
  await settingsTrigger.hover();await page.mouse.down();
  try{await assertStaticGeometry(settingsTrigger,"M2_PRESS_STAYS_STATIC");}
  finally{await page.mouse.move(1,1);await page.mouse.up();}
  await page.emulateMedia({reducedMotion:"no-preference"});await choose("system");
  await page.evaluate(()=>{window.__motionRoute=document.querySelector('[data-community-motion="route"]');});await observeEntry();
  await page.locator('.community-primary-link[href="/en/forum"]').click();await page.waitForURL(url=>url.pathname==="/en/forum");
  await page.locator(".community-forum-page").waitFor();
  await waitForMotion("ROUTE_ENTRY_OBSERVED",()=>window.__motionObserved===true);await page.emulateMedia({reducedMotion:"reduce"});
  await assertSettled("SYSTEM_CHANGE_SETTLES_REAL_ROUTE_FRAMES");
  assert.equal(await page.evaluate(()=>window.__motionRoute===document.querySelector('[data-community-motion="route"]')),true,"SPA_ROUTE_CONTAINER_RETAINED");
  await page.emulateMedia({reducedMotion:"no-preference"});await choose("on");
  await page.getByRole("button",{name:"Open settings",exact:true}).filter({visible:true}).click();
  const settings=page.getByRole("dialog",{name:"Settings",exact:true}),off=settings.getByRole("button",{name:labels.off});await off.click({trial:true});
  // 浏览器后退时全局设置仍保持打开，直接用真实开关中断页面进入。
  await observeEntry();await page.goBack();await page.waitForURL(url=>url.pathname==="/en/charts");await waitForMotion("ROUTE_ENTRY_OBSERVED_BACK",()=>window.__motionObserved===true);
  await off.click();await waitForMotion("MODE_OFF_APPLIED",()=>document.documentElement.dataset.motion==="off");await assertSettled("EXPLICIT_OFF_SETTLES_REAL_ROUTE_FRAMES");
  await settings.getByRole("button",{name:"Close settings",exact:true}).click();await settings.waitFor({state:"hidden"});await card.hover();
  await assertStaticGeometry(card,"EXPLICIT_OFF_CARD_STATIC");
  await assertStaticGeometry(cover,"EXPLICIT_OFF_COVER_STATIC");
  await page.reload();await page.locator("main h1").first().waitFor();
  assert.equal(await page.locator("html").getAttribute("data-motion"),"off","OFF_SURVIVES_RELOAD");
  await visit('/en');
  await choose('on');
  assert.equal(await page.locator('main [data-community-motion="ambient"], main .community-hero-orbit').count(),0,"HOME_HAS_NO_DECORATIVE_LOOP");
  if(authenticated){
   await visit("/en/settings/profile");const field=page.locator('input[name="nickname"]');await field.waitFor();const previous=await field.inputValue();
   try{
    await field.fill("Motion unsaved draft");await field.evaluate(el=>{window.__motionField=el;});
    await choose("on");await choose("off");
    assert.equal(await field.evaluate(el=>el===window.__motionField),true,"PREFERENCE_PRESERVES_INPUT_INSTANCE");
    assert.equal(await field.inputValue(),"Motion unsaved draft","PREFERENCE_PRESERVES_UNSAVED_INPUT");
    await field.focus();await page.evaluate(()=>{location.hash="motion-check";});
    await page.waitForURL(url=>url.hash==="#motion-check");
    assert.equal(await field.inputValue(),"Motion unsaved draft","HASH_PRESERVES_UNSAVED_INPUT");
    assert.equal(await field.evaluate(el=>el===document.activeElement),true,"HASH_PRESERVES_INPUT_FOCUS");
   }finally{await field.fill(previous);}
  }
 }catch(error){primary=error;primaryFailed=true;}
 // 清理逐项独立尝试：保留首次错误，其余步骤仍继续，避免掩盖主流程失败。
 let cleanupFailed=false,cleanupError;
 const attemptCleanup=async action=>{try{await action();}catch(error){if(!cleanupFailed){cleanupFailed=true;cleanupError=error;}}};
 await attemptCleanup(()=>choose(originalMode));
 await attemptCleanup(()=>page.evaluate(value=>{if(value===null)localStorage.removeItem("adx-reduce-motion");else localStorage.setItem("adx-reduce-motion",value);window.__motionObserver?.disconnect();delete window.__motionObserver;delete window.__motionObserved;delete window.__motionRoute;delete window.__motionField;},stored));
 await attemptCleanup(()=>page.emulateMedia({reducedMotion:"no-preference"}));
 if(primaryFailed)throw primary;
 if(cleanupFailed)throw cleanupError;
}

// 在已加载的中文谱面预览上操作外观偏好；不重新加载预览或更改难度。
export async function exerciseMotionPlayer({page,preview,playing=false}){
 const stored=await page.evaluate(()=>localStorage.getItem('adx-reduce-motion'));
 const original=stored==='on'?'on':stored==='off'||stored==='1'?'off':'system';
 const names={on:/^开启动画/,off:/^减少动画/,system:/^跟随系统 遵循设备/};
 const canvas=preview.locator('canvas'),seek=preview.getByRole('slider',{name:'拖动预览时间轴',exact:true}),difficulty=await preview.locator('[data-preview-difficulty][aria-pressed="true"]').getAttribute('data-preview-difficulty');
 await canvas.evaluate(el=>{window.__motionCanvas=el;});await seek.evaluate(el=>{window.__motionSeek=el;});
 async function choose(mode){
  await page.getByRole('button',{name:'打开设置',exact:true}).filter({visible:true}).click();const sheet=page.getByRole('dialog',{name:'设置',exact:true});await sheet.waitFor();await sheet.getByRole('button',{name:names[mode]}).click();
  await page.waitForFunction(mode=>document.documentElement.dataset.motion===mode,mode);await sheet.getByRole('button',{name:'关闭设置',exact:true}).click();await sheet.waitFor({state:'hidden'});
 }
 try{
  for(const mode of ['off','on']){
   const before=Number(await seek.inputValue());await choose(mode);
   assert.equal(await canvas.evaluate(el=>el===window.__motionCanvas),true,'MOTION_PRESERVES_PLAYER_CANVAS');assert.equal(await seek.evaluate(el=>el===window.__motionSeek),true,'MOTION_PRESERVES_PLAYER_CONTROL');assert.equal(await preview.locator('[data-preview-difficulty][aria-pressed="true"]').getAttribute('data-preview-difficulty'),difficulty);
   const after=Number(await seek.inputValue());
   if(playing){assert.equal(await preview.getByRole('button',{name:'暂停',exact:true}).isVisible(),true,'MOTION_PRESERVES_PLAYING');assert.ok(after>=before,'MOTION_MUST_NOT_RESET_CLOCK');}
   else{assert.ok(Math.abs(after-before)<=0.03,'MOTION_PRESERVES_PAUSED_POSITION');assert.equal(await preview.getByRole('button',{name:'播放',exact:true}).isEnabled(),true);}
   assert.equal(await preview.getByRole('alert').count(),0,'MOTION_PLAYER_RENDER_ERROR');
  }
 }finally{
  await choose(original);await page.evaluate(value=>{if(value===null)localStorage.removeItem('adx-reduce-motion');else localStorage.setItem('adx-reduce-motion',value);delete window.__motionCanvas;delete window.__motionSeek;},stored);
 }
}
