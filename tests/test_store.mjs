/* Actual-browser checks. Run against a freshly built output:
 * STORE_PREVIEW_DIR=/tmp/57store-new-preview node --test tests/test_store.mjs
 * Requires Playwright and its Chromium browser; no network service is used.
 */
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import test from 'node:test';

const preview=process.env.STORE_PREVIEW_DIR;

test('Store browser QA',{skip:!preview,timeout:120000},async t=>{
  const {chromium}=createRequire(import.meta.url)('playwright');
  const root=path.resolve(preview);
  const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.woff2':'font/woff2','.svg':'image/svg+xml','.gif':'image/gif','.png':'image/png','.webp':'image/webp'};
  const server=createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      let file=path.resolve(root,'.'+pathname);
      if(file!==root&&!file.startsWith(root+path.sep))throw Error('Path leaves output');
      if((await stat(file)).isDirectory())file=path.join(file,'index.html');
      response.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
      response.end(await readFile(file));
    } catch {response.writeHead(404);response.end('Not found');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const open=async(options={})=>{
    const context=await browser.newContext(options),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/',{waitUntil:'networkidle'});
    return {context,page,errors};
  };

  // Native coordinates in the two 672 × 1708 renders, independent of the CSS boxes.
  const targets=[
    ['entrance','/street/',341,99],
    ['receipt','/receipt/',128,347],
    ['flux','https://flux.fivsevn.com/',426,437],
    ['savour','https://savour.fivsevn.com/',312,742],
    ['sys','/sys/',198,1428],
  ];

  for(const [width,height] of [[320,568],[375,667],[768,1024],[1440,900]]){
    await t.test(`Street round trip at ${width}px`,async t=>{
      const context=await browser.newContext({viewport:{width,height},javaScriptEnabled:width!==320});
      t.after(()=>context.close());
      const page=await context.newPage();
      await page.goto(origin+'/');
      const still=await page.locator('#still').getAttribute('src');
      await Promise.all([page.waitForURL(origin+'/street/'),page.locator('a[data-object="entrance"]').click()]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow on the street');
      assert.equal(await page.locator('image#store-threshold').getAttribute('href'),still,'The street shows the same room at its threshold');
      const shop=page.locator('details.bookshop');
      const door=shop.locator('summary');
      assert.ok(await page.locator('.shop-sign[aria-label="book"]').isVisible(),'The lowercase book sign is visible');
      assert.equal(await page.locator('.road').count(),0,'No roadway separates the two buildings');
      // Only the room is clickable, excluding the image margins.
      const artwork=page.locator('img#bookseller');
      assert.deepEqual(await artwork.evaluate(i=>[i.naturalWidth,i.naturalHeight]),[384,430]);
      const facade=await door.boundingBox();
      const entrance=await page.locator('a.return-store').boundingBox();
      assert.ok(facade.x>=0 && facade.y>=0 && facade.height>facade.width,'The narrow shop stays in frame');
      assert.ok(facade.x+facade.width<entrance.x+entrance.width/2,'The shop sits to the left of the doors');
      const gap=(entrance.y-facade.y-facade.height)/facade.height;
      assert.ok(gap>=.25 && gap<=.55,`Expected a gap of 25–55% of the shop height, got ${(gap*100).toFixed(1)}%`);
      await page.mouse.click(facade.x+facade.width*.4,facade.y+facade.height*.8);
      assert.equal(await shop.getAttribute('open')!==null,true,'Click to turn a page');
      await door.press('Enter');
      assert.equal(await shop.getAttribute('open'),null,'Turn the page back with the keyboard');
      await Promise.all([page.waitForURL(origin+'/'),page.locator('a.return-store').click()]);
      assert.equal(await page.locator('body.store-home').count(),1);
    });

    await t.test(`Room links, artwork and keyboard at ${width}px`,async t=>{
      const {context,page,errors}=await open({viewport:{width,height},reducedMotion:'reduce'});
      t.after(()=>context.close());
      assert.equal(await page.locator('h1').innerText(),'57STORE ゴナナストア');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow');
      const scrolling=await page.evaluate(()=>({
        scrollbar:getComputedStyle(document.documentElement).scrollbarWidth,
        webkit:CSS.supports('selector(::-webkit-scrollbar)'),
        webkitDisplay:getComputedStyle(document.documentElement,'::-webkit-scrollbar').display,
        vertical:document.documentElement.scrollHeight>innerHeight
      }));
      assert.equal(scrolling.scrollbar,'none','The document scrollbar stays hidden');
      if(scrolling.webkit)assert.equal(scrolling.webkitDisplay,'none','The WebKit scrollbar also stays hidden');
      await page.mouse.move(width/2,height/2);
      await page.mouse.wheel(500,0);await page.waitForTimeout(80);
      assert.equal(await page.evaluate(()=>scrollX),0,'Horizontal wheel input cannot move the page sideways');
      if(scrolling.vertical){
        await page.mouse.wheel(0,240);
        await page.waitForFunction(()=>scrollY>0,null,{timeout:3000});
        assert.equal(await page.evaluate(()=>scrollX),0,'Vertical wheel input only moves the page vertically');
        await page.waitForTimeout(100);
        await page.evaluate(()=>scrollTo(0,0));
        await page.waitForFunction(()=>scrollY===0);
      }
      const room=page.locator('main.night-store > figure.room');
      assert.equal(await room.locator('img').count(),2);
      assert.equal(await page.locator('button, dialog, #room-note, [data-note-title]').count(),0);
      assert.equal(await room.locator('a').count(),targets.length);
      for(const [id,ext] of [['motion','gif'],['still','png']]){
        const image=room.locator('img#'+id);
        assert.equal(await image.isVisible(),id==='still');
        assert.match(await image.getAttribute('src'),/^\/store\/assets\/room-[a-f\d]+\.(?:gif|png)$/i);
        assert.equal(path.extname(await image.getAttribute('src')),'.'+ext);
        assert.deepEqual(await image.evaluate(el=>[el.naturalWidth,el.naturalHeight]),[672,1708]);
      }
      // Scroll the *artwork* point into view. A misplaced yet clickable link must fail.
      const objectAt=([x,y])=>page.evaluate(([x,y])=>{
        const image=document.querySelector('.room img#still');
        const box=image.getBoundingClientRect();
        window.scrollBy(0,box.top+box.height*y/1708-innerHeight/2);
        const after=image.getBoundingClientRect();
        return document.elementFromPoint(after.left+after.width*x/672,after.top+after.height*y/1708)
          ?.closest('a,button')?.dataset.object || null;
      },[x,y]);
      for(const [key,href,x,y] of targets){
        const link=room.locator('a[data-object="'+key+'"]');
        assert.equal(await link.getAttribute('href'),href);
        assert.ok(await link.getAttribute('aria-label'));
        assert.equal(await objectAt([x,y]),key,'Exposed artwork hotspot: '+key);
        await page.keyboard.press('Tab');
        assert.equal(await link.evaluate(el=>el===document.activeElement),true,'Tab order: '+key);
        assert.notEqual(await link.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
      }
      for(const point of [[467,435],[506,435],[286,748],[336,748],[311,708],[580,1110],[156,1318]]){
        assert.equal(await objectAt(point),null,'Other products and fixtures are inert at '+point);
      }
      assert.deepEqual(errors,[]);
    });
  }

  await t.test('Green products navigate by touch without contacting external sites',async t=>{
    const {context,page}=await open({viewport:{width:375,height:667},hasTouch:true});
    t.after(()=>context.close());
    await context.route('https://*.fivsevn.com/**',route=>route.fulfill({status:200,contentType:'text/html',body:'OK'}));
    for(const [key,href,x,y] of targets.filter(([,url])=>url.startsWith('https:'))){
      await page.goto(origin+'/');
      const image=page.locator('#motion');
      assert.equal(await image.isVisible(),true);
      const box=await image.boundingBox();
      await Promise.all([page.waitForURL(href),page.touchscreen.tap(box.x+box.width*x/672,box.y+box.height*y/1708)]);
      assert.equal(page.url(),href,key);
    }
  });

  await t.test('Receipt and SYS navigate directly, with CCTV reached inside SYS',async t=>{
    const {context,page,errors}=await open({viewport:{width:375,height:667}});
    t.after(()=>context.close());
    assert.deepEqual(await page.locator('.room a[href]').evaluateAll(anchors=>anchors.map(a=>a.getAttribute('href')).sort()),targets.map(([,href])=>href).sort());
    assert.equal(await page.locator('[data-object="cctv"], .room-console').count(),0,'The office has one directly linked computer');
    for(const destination of ['/receipt/','/sys/']){
      await page.goto(origin+'/',{waitUntil:'networkidle'});
      await Promise.all([page.waitForURL(origin+destination),page.locator(`.room a[href="${destination}"]`).click()]);
      assert.ok(await page.locator('body').innerText());
    }
    await Promise.all([page.waitForURL(origin+'/cctv/'),page.locator('.store-module-select a[href="/cctv/"]').click()]);
    assert.equal(await page.locator('body.store-cctv').count(),1,'The existing terminal selector retains CCTV access');
    assert.deepEqual(errors,[]);
  });

  await t.test('Links lose underlines while their individual authored colors remain',async t=>{
    const context=await browser.newContext({viewport:{width:375,height:667}});
    t.after(()=>context.close());
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=await context.newPage();
    const rgb=hex=>'rgb('+hex.slice(1).match(/../g).map(component=>parseInt(component,16)).join(', ')+')';
    for(const route of ['/receipt/','/sys/','/cctv/','/cache/','/fragment/']){
      await page.goto(origin+route,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>[...document.querySelectorAll('link[rel=stylesheet]')].every(link=>link.sheet));
      const result=await page.evaluate(()=>{
        const rootStyle=getComputedStyle(document.documentElement);
        const secondary=rootStyle.getPropertyValue('--wp--preset--color--secondary').trim();
        const contrast=rootStyle.getPropertyValue('--wp--preset--color--contrast').trim();
        const anchors=[...document.querySelectorAll('body a[href]')].filter(anchor=>anchor.textContent.trim());
        const shared=[...document.querySelectorAll('link[rel=stylesheet]')].filter(link=>new URL(link.href).pathname==='/site-assets/links.css');
        const links=anchors.map(anchor=>({
          text:anchor.textContent.replace(/\s+/g,' ').trim().slice(0,80),href:anchor.getAttribute('href'),
          color:getComputedStyle(anchor).color,decoration:getComputedStyle(anchor).textDecorationLine
        }));
        shared.forEach(link=>{link.disabled=true});
        links.forEach((link,index)=>{link.authoredColor=getComputedStyle(anchors[index]).color});
        shared.forEach(link=>{link.disabled=false});
        return {secondary,contrast,sharedStylesheet:shared.length===1,links};
      });
      assert.match(result.secondary,/^#[\da-f]{6}$/i);
      assert.match(result.contrast,/^#[\da-f]{6}$/i);
      assert.equal(result.sharedStylesheet,true,`${route} loads the shared text-link stylesheet`);
      if(route!=='/fragment/')assert.ok(result.links.length,`${route} exercises authored text anchors`);
      for(const link of result.links){
        assert.equal(link.color,link.authoredColor,`${route} ${link.text}: preserve its authored color`);
        assert.equal(link.decoration,'none',`${route} ${link.text}: no underline`);
      }
      if(route==='/sys/'||route==='/cctv/'){
        const dayLinks=result.links.filter(link=>link.text==='DAY SHIFT');
        assert.equal(dayLinks.length,1,'The original DAY SHIFT link remains');
        assert.equal(new URL(dayLinks[0].href,origin).hostname,'57dayshift.wordpress.com');
        assert.equal(dayLinks[0].color,rgb(result.contrast),'DAY SHIFT retains its original gray');
        assert.equal(await page.locator('.store-session a').evaluate(anchor=>getComputedStyle(anchor).color),rgb(result.secondary),'EXIT retains its existing green');
        assert.deepEqual(await page.locator('.store-terminal-header .store-module-row').evaluateAll(rows=>rows.map(row=>({tag:row.tagName,linked:row.matches('a')||Boolean(row.querySelector('a'))}))),[{tag:'P',linked:false},{tag:'P',linked:false}]);
        const day=page.getByRole('link',{name:'DAY SHIFT',exact:true});await day.hover();
        const hovered=await day.evaluate(anchor=>({color:getComputedStyle(anchor).color,decoration:getComputedStyle(anchor).textDecorationLine}));
        assert.equal(hovered.color,rgb(result.contrast),'DAY SHIFT keeps its original gray while hovered');
        assert.equal(hovered.decoration,'none','DAY SHIFT has no underline while hovered');
      }
      if(route==='/receipt/'){
        const returning=page.locator('a.receipt-store-return');
        const state=await returning.evaluate(anchor=>{
          const line=anchor.closest('p'),walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT),brackets=[];
          for(let node=walker.nextNode();node;node=walker.nextNode()){
            const characters=node.textContent.replace(/[^\[\]]/g,'');
            if(characters)brackets.push({characters,inside:anchor.contains(node),color:getComputedStyle(node.parentElement).color});
          }
          return {text:anchor.textContent.trim(),line:line.textContent,brackets,color:getComputedStyle(anchor).color};
        });
        assert.equal(state.text,'STORE','Only STORE belongs to the return hyperlink');
        assert.match(state.line,/\[\s*STORE\s*\]/);
        assert.equal(state.brackets.map(part=>part.characters).join(''),'[]');
        assert.ok(state.brackets.every(part=>!part.inside&&part.color==='rgb(255, 255, 255)'),'Both white brackets remain outside the link');
        assert.equal(state.color,rgb(result.secondary),'STORE keeps its existing green');
        await returning.hover();
        const hovered=await returning.evaluate(anchor=>({color:getComputedStyle(anchor).color,decoration:getComputedStyle(anchor).textDecorationLine}));
        assert.equal(hovered.color,rgb(result.secondary),'STORE remains green while hovered');
        assert.equal(hovered.decoration,'none','STORE remains without an underline while hovered');
      }
    }
  });

  await t.test('Reduced motion uses a still image unless the motion fragment is present',async t=>{
    const {context,page}=await open({viewport:{width:375,height:667},reducedMotion:'reduce'});
    t.after(()=>context.close());
    const visible=()=>page.locator('.room img:visible').evaluateAll(images=>images.map(image=>image.id));
    assert.deepEqual(await visible(),['still']);
    await page.goto(origin+'/#motion');
    assert.deepEqual(await visible(),['motion']);
    await page.goto(origin+'/');
    assert.deepEqual(await visible(),['still']);
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.deepEqual(await visible(),['motion']);
  });

  await t.test('Direct SYS and its CCTV selector work without JavaScript',async t=>{
    const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:375,height:667}});
    t.after(()=>context.close());
    const page=await context.newPage();await page.goto(origin+'/');
    assert.equal(await page.locator('.room button').count(),0);
    assert.equal(await page.locator('.room a[href="/cctv/"]').count(),0);
    for(const destination of ['/receipt/','/sys/']){
      await page.goto(origin+'/');
      await Promise.all([page.waitForURL(origin+destination),page.locator(`.room a[href="${destination}"]`).click()]);
    }
    await Promise.all([page.waitForURL(origin+'/cctv/'),page.locator('.store-module-select a[href="/cctv/"]').click()]);
    assert.equal(await page.locator('body.store-cctv').count(),1);
  });
});
