// Local UI acceptance test. API fixtures are synthetic; no production requests.
// RB_PLAYWRIGHT_ROOT may point at the desktop runtime's node_modules directory.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const require=createRequire(process.env.RB_PLAYWRIGHT_ROOT?path.join(process.env.RB_PLAYWRIGHT_ROOT,'package.json'):import.meta.url);
const {chromium}=require('playwright');
const root=fileURLToPath(new URL('../public/',import.meta.url));
const server=createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;const file=path.resolve(root,'.'+(name==='/admin'?'/index.html':name));if(!file.startsWith(root)){res.writeHead(404).end();return;}res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');res.end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true,...(process.env.RB_BROWSER_CHANNEL?{channel:process.env.RB_BROWSER_CHANNEL}:{})});
try{
 const context=await browser.newContext();const page=await context.newPage();const failures=[];page.on('pageerror',error=>failures.push(error.message));
 const id='a'.repeat(64),sha='b'.repeat(40),time=new Date().toISOString();
 const incident={id,module:'payments',code:'SERVER_EXCEPTION',severity:'critical',message:'Exceção não tratada no servidor.',stack:'index.ts:100:4',occurrences:4,first_seen:time,last_seen:time,status:'open',issue_number:null,pr_number:null};
 const config={enabled:1,min_severity:'error',daily_limit:1000,retention_days:30,auto_issues:0,notifications:1,github_enabled:1};let saved=false;
 await context.addInitScript(()=>localStorage.setItem('rb_admin_token','synthetic-only'));
 await page.route('**/api/**',async route=>{
   const p=new URL(route.request().url()).pathname;const method=route.request().method();let value={};
   if(p==='/api/v1/me')value={role:'admin'};
   else if(p.endsWith('/ai-monitor/config')){if(method==='PUT'){Object.assign(config,route.request().postDataJSON());saved=true;}value={config,githubConfigured:true,encryptionConfigured:true,repository:'DiogoRibeiroBarros/rbfinanceirosite'};}
   else if(p.endsWith('/overview')&&p.includes('ai-monitor'))value={stats:{detected:1,critical:1,recurring:1,investigating:0,issues:0,proposed:0,pending:0,resolved:0},days:[{day:time.slice(0,10),total:4}],modules:[{module:'payments',total:4}],errors:[incident]};
   else if(p.endsWith('/notifications'))value={notifications:[incident]};
   else if(p.endsWith('/activities'))value={activities:[]};
   else if(p.endsWith('/investigate'))value={url:'https://chatgpt.com/codex',message:'Inicie manualmente no Codex.',prompt:'Contexto sintético'};
   else if(p.endsWith('/pull'))value={pull:{number:7,title:'Correção de teste',summary:'Diagnóstico informado pelo autor.',state:'open',sha,files:[{filename:'src/index.ts',additions:1,deletions:1,patch:'-before\n+after'}],checks:[{name:'unit-tests',status:'completed',conclusion:'success'}],statuses:[],url:'https://github.com/DiogoRibeiroBarros/rbfinanceirosite/pull/7',risks:'Revisão humana necessária.'}};
   else if(p.endsWith('/errors/'+id))value={error:incident,activities:[]};
   await route.fulfill({json:value});
 });
 const out=fileURLToPath(new URL('../dist/monitor-qa/',import.meta.url));await mkdir(out,{recursive:true});
 await page.setViewportSize({width:1440,height:1000});await page.goto(`http://127.0.0.1:${server.address().port}/admin`);
 await page.locator('[data-page="monitor"]').click();await page.getByText('Erros detectados',{exact:true}).waitFor();
 await page.screenshot({path:path.join(out,'desktop.png'),fullPage:true});
 await page.locator('[data-monitor="select"]').last().click();await page.getByRole('heading',{name:'Stack trace sanitizado'}).waitFor();
 await page.locator('[data-monitor="investigate"]').click();await page.getByRole('heading',{name:'Continuar no Codex'}).waitFor();
 await page.locator('#monitor-pr-number').fill('7');await page.locator('[data-monitor="link-pull"]').click();await page.getByRole('heading',{name:'Resultados das verificações'}).waitFor();
 await page.screenshot({path:path.join(out,'review.png'),fullPage:true});
 await page.locator('[data-monitor="tab"][data-id="settings"]').click();await page.locator('[name="daily_limit"]').fill('500');await page.getByRole('button',{name:'Salvar configurações',exact:true}).click();await page.getByText('Configurações salvas.',{exact:true}).waitFor();assert.ok(saved);
 await page.setViewportSize({width:390,height:844});
 await page.locator('[data-monitor="tab"][data-id="overview"]').click();await page.locator('.rb-brand-toast').waitFor({state:'detached'});await page.screenshot({path:path.join(out,'mobile.png'),fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Mobile horizontal overflow');
 await page.locator('[data-monitor="select"]').last().click();await page.getByRole('heading',{name:'Stack trace sanitizado'}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Detail horizontal overflow');
 assert.deepEqual(failures,[]);console.log('UI desktop/mobile OK: navigation, details, Codex handoff, PR, settings, no overflow or JS errors.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
