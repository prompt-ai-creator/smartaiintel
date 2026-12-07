import {articlePage} from './article-template.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import MarkdownIt from 'markdown-it';
import {homepage,categoryPage,topicPage,inFocusTopics,matchTopicArticles} from './homepage.mjs';
const root=process.cwd(), dest=path.join(root,'_site');
const md=new MarkdownIt({html:false,linkify:false,typographer:true});
const sections={ 'us-news':['US News','Austin J.'],world:['World & Global Affairs','Ethan R.'],security:['War & Security','Mason T.'],technology:['Technology & AI','Logan M.'],business:['Business & Economy','Carter B.'],sports:['Football & Sports','Jordan W.'],africa:['Africa & Diaspora','Ethan R.']};
const origin='https://smartaiintel.com';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const json=o=>JSON.stringify(o).replace(/</g,'\\u003c');
const https=s=>{try{return new URL(s).protocol==='https:'}catch{return false}};
const stamp=v=>{const d=new Date(v);if(!v||!Number.isFinite(d.getTime()))throw Error('Valid date required');return d.toISOString()};
const nice=s=>new Date(s).toLocaleString('en-GB',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'})+' UTC';

// Resolve first-publication metadata from the existing live page, not from a draft placeholder.
// On the initial release, the build timestamp becomes the publication timestamp.
// Later builds retain that original timestamp. Fail closed on unexpected responses.
async function publicationDate(slug,title,notBefore){
 const url=origin+'/articles/'+slug+'/';
 let response;
 try{response=await fetch(url,{signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}})}
 catch(e){throw Error(`${slug}: cannot verify existing publication timestamp (${e.message}). Retry the build; do not invent a date.`)}
 if(response.status===404)return new Date().toISOString();
 if(!response.ok)throw Error(`${slug}: publication date lookup returned HTTP ${response.status}.`);
 const page=await response.text();
 const scripts=[...page.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
 for(const match of scripts){
  let item;try{item=JSON.parse(match[1])}catch{continue}
  if(item['@type']!=='NewsArticle'||item.mainEntityOfPage!==url)continue;
  const published=stamp(item.datePublished);
  if(new Date(published)<new Date(notBefore)||new Date(published)>new Date())throw Error(`${slug}: existing publication date conflicts with the source date or build clock. Manual review required.`);
  return published;
 }
 throw Error(`${slug}: a live page exists but its original publication timestamp could not be verified. Manual review required.`);
}

await fs.rm(dest,{recursive:true,force:true});await fs.mkdir(dest,{recursive:true});
for(const file of ['index.html','styles.css','script.js','article.css','homepage-live.js','_headers','manifest.json','sw.js','ads.txt','favicon.ico','favicon-48x48.png','favicon-96x96.png','favicon-192x192.png','apple-touch-icon.png','assets','admin']){try{await fs.cp(path.join(root,file),path.join(dest,file),{recursive:true})}catch(e){if(e.code!=='ENOENT')throw e}}
const authorProfiles=JSON.parse(await fs.readFile('content/authors.json','utf8'));
const soleAuthor=authorProfiles.length===1?authorProfiles[0].name:'';
await fs.mkdir('content/articles',{recursive:true});
const input=await fs.readdir('content/articles');const articles=[],heldArticles=[];
for(const file of input.filter(f=>f.endsWith('.md'))){
 const slug=file.slice(0,-3);if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error(`Invalid slug: ${file}`);
 const {data:d,content}=matter(await fs.readFile('content/articles/'+file,'utf8'));
 // Unpublished drafts must not block deployment of the existing publication.
 // Approval alone does not override an explicit editorial hold.
 if(d.editorial_approved!==true||d.publication_hold===true){
  console.log(`Skipped unpublished article: ${file}${d.publication_hold===true?' (publication hold)':' (draft)'}`);
  continue;
 }
 for(const field of ['title','summary','description'])if(typeof d[field]!=='string'||!d[field].trim())throw Error(`${file}: ${field} required.`);
 if(!content.trim()||!sections[d.section])throw Error(`${file}: body and valid section required.`);
 if(!Array.isArray(d.sources)||!d.sources.length||d.sources.some(s=>!s.title||!https(s.url)))throw Error(`${file}: named HTTPS sources required.`);
 let resolvedDate=d.date;
 if(d.date_mode==='first-publication'){
  const sourceDate=stamp(d.source_not_before);
  const releaseDate=d.release_not_before?stamp(d.release_not_before):sourceDate;
  const notBefore=sourceDate>releaseDate?sourceDate:releaseDate;
  if(new Date()<new Date(notBefore)){
   heldArticles.push({slug,notBefore});
   console.log(`Held ${file}: release/source threshold ${notBefore} is later than the build clock.`);
   continue;
  }
  resolvedDate=await publicationDate(slug,d.title,notBefore);
 }
 const date=stamp(resolvedDate),updated=d.updated?stamp(d.updated):date;if(updated<date)throw Error(`${file}: update predates publication.`);
 if(new Date(date)>new Date())throw Error(`${file}: future publication dates need a scheduled publishing service, not yet configured.`);
 if(d.image){if(!/^\/assets\/[a-zA-Z0-9_./-]+$/.test(d.image)||d.image.includes('..')||!d.image_alt||!d.image_credit)throw Error(`${file}: local image, alt text and rights note required.`);const imgBuf=await fs.readFile(path.join(dest,d.image.slice(1)));d.image=`${d.image}?v=${createHash('md5').update(imgBuf).digest('hex').slice(0,8)}`}
 articles.push({...d,slug,date,updated,rawBody:content,html:md.render(content),sectionLabel:sections[d.section][0],author:soleAuthor||d.author||sections[d.section][1],url:origin+'/articles/'+slug+'/'});
}
articles.sort((a,b)=>b.date.localeCompare(a.date));
const bbcCssHash=createHash('md5').update(await fs.readFile(path.join(dest,'assets/bbc-breaking.css'))).digest('hex').slice(0,8);
const bbcJsHash=createHash('md5').update(await fs.readFile(path.join(dest,'assets/bbc-breaking.js'))).digest('hex').slice(0,8);
const stylesCssHash=createHash('md5').update(await fs.readFile(path.join(dest,'styles.css'))).digest('hex').slice(0,8);
const homeJsHash=createHash('md5').update(await fs.readFile(path.join(dest,'homepage-live.js'))).digest('hex').slice(0,8);
const logoWideHash=createHash('md5').update(await fs.readFile(path.join(dest,'assets/smartai-news-logo-wide.webp'))).digest('hex').slice(0,8);
const logoDarkHash=createHash('md5').update(await fs.readFile(path.join(dest,'assets/smartai-news-logo-dark.webp'))).digest('hex').slice(0,8);
const brandLogoUrl=`/assets/smartai-news-logo-wide.webp?v=${logoWideHash}`;
const brandLogoDarkUrl=`/assets/smartai-news-logo-dark.webp?v=${logoDarkHash}`;
const stampHomeAssets=s=>s.replace('/styles.css?v=4',`/styles.css?v=${stylesCssHash}`).replace('/homepage-live.js?v=4',`/homepage-live.js?v=${homeJsHash}`).replaceAll('/assets/smartai-news-logo-wide.webp',brandLogoUrl);
const brandIdentityHead='<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png"><link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png"><link rel="icon" type="image/png" sizes="192x192" href="/favicon-192x192.png"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"><meta property="og:site_name" content="SMARTAI News"><meta name="application-name" content="SMARTAI News"><meta name="apple-mobile-web-app-title" content="SMARTAI News">';
const publisherSchema={'@type':'NewsMediaOrganization',name:'SMARTAI News',url:`${origin}/`,email:'info@smartaiintel.com',sameAs:['https://bsky.app/profile/smartaiintel.com','https://flipboard.com/@smartainewsdesk'],logo:{'@type':'ImageObject',url:`${origin}/assets/smartai-news-logo-wide.png`,width:436,height:372}};
const homeWebsiteSchema={'@context':'https://schema.org','@type':'WebSite',name:'SMARTAI News',alternateName:'SmartAI News',url:`${origin}/`};
const homeOrgSchema={'@context':'https://schema.org',...publisherSchema,publishingPrinciples:`${origin}/editorial-policy/`,correctionsPolicy:`${origin}/editorial-policy/`,actionableFeedbackPolicy:`${origin}/contact/`,contactPoint:{'@type':'ContactPoint',contactType:'editorial',email:'bloggerinvitro@gmail.com',url:`${origin}/contact/`}};
const adsenseHead='<meta name="google-adsense-account" content="ca-pub-7562364456725440"><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7562364456725440" crossorigin="anonymous"></script>';
const bbcBreakingHead=`<link rel="manifest" href="/manifest.json"><link rel="stylesheet" href="/assets/bbc-breaking.css?v=${bbcCssHash}"><script src="/assets/bbc-breaking.js?v=${bbcJsHash}" defer></script>`;
const ownerShieldScript="<script>(function(){try{var k='sai_owner',u=new URL(location.href),q=u.searchParams.get('owner'),m='';if(location.pathname.indexOf('/admin')===0){localStorage.setItem(k,'1')}if(q!==null){var v=q.toLowerCase();if(v==='1'||v==='true'||v==='on'){localStorage.setItem(k,'1');m='Owner Mode ON \\u2014 Your visits on this browser will not be counted in SmartAIIntel analytics.'}else if(v==='0'||v==='false'||v==='off'){localStorage.removeItem(k);m='Owner Mode OFF \\u2014 Normal visitor counting restored on this browser.'}else{m=localStorage.getItem(k)==='1'?'Owner Mode is ACTIVE on this browser (visits excluded).':'Owner Mode is OFF on this browser.'}u.searchParams.delete('owner');history.replaceState(null,'',u.pathname+u.search+u.hash);addEventListener('DOMContentLoaded',function(){var d=document.createElement('div');d.textContent=m;d.style.cssText='position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#111827;color:#fff;padding:11px 18px;border-radius:999px;font:600 13px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.28);z-index:99999;max-width:92vw;text-align:center;border:1px solid #10b981';document.body.appendChild(d);setTimeout(function(){d.remove()},4500)})}if(localStorage.getItem(k)!=='1')return;var rx=/cloudflareinsights\\.com|\\/cdn-cgi\\/rum|google-analytics\\.com|analytics\\.google\\.com|googletagmanager\\.com/i;if(navigator.sendBeacon){var sb=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(url,data){if(rx.test(String(url)))return true;return sb(url,data)}}if(window.fetch){var fe=window.fetch.bind(window);window.fetch=function(inp,init){var url=typeof inp==='string'?inp:(inp&&inp.url)||'';if(rx.test(url))return Promise.resolve(new Response(null,{status:204}));return fe(inp,init)}}if(window.XMLHttpRequest){var xo=XMLHttpRequest.prototype.open,xs=XMLHttpRequest.prototype.send;XMLHttpRequest.open=function(mth,url){this.__saiBlk=rx.test(String(url));return xo.apply(this,arguments)};XMLHttpRequest.prototype.send=function(){if(this.__saiBlk)return;return xs.apply(this,arguments)}}if(window.MutationObserver){new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var ns=ms[i].addedNodes;for(var j=0;j<ns.length;j++){var n=ns[j];if(n&&n.tagName==='SCRIPT'&&rx.test(n.src||'')){n.removeAttribute('src');n.type='javascript/blocked';n.remove()}}}}).observe(document.documentElement,{childList:true,subtree:true})}}catch(e){}})();</script>";
// SEO meta helpers (Ahrefs audit, Nov 20): descriptions + Open Graph/Twitter for hub and policy pages.
const defaultOgImage=`${origin}/assets/smartai-news-icon-512.png`;
const socialMeta=(title,desc,url)=>`<meta name="description" content="${esc(desc)}"><meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${defaultOgImage}"><meta name="twitter:card" content="summary">`;
const pageDescriptions={about:'About SMARTAI News, an independent digital news publication covering US news, world affairs, security, technology, AI, business and sports.',contact:'Contact SMARTAI News with news tips, reader feedback, press enquiries or correction requests. Email our newsroom or follow us on Bluesky and Flipboard.','editorial-policy':'How SMARTAI News reports, reviews and corrects its journalism: our editorial standards, sourcing rules and corrections policy for readers.',privacy:'SMARTAI News privacy policy: what data we collect, how cookies, analytics and advertising work on smartaiintel.com, and the choices you have.',terms:'Terms of use for SMARTAI News: the rules that apply when you read, share or link to articles and other content published on smartaiintel.com.'};
const sectionDescriptions={africa:'Africa and diaspora news from SMARTAI News: US, UK, Canada and Europe visas, immigration, deportations, lobbying and policy decisions that affect Nigerians and Africans at home and abroad.','us-news':'Breaking US news from SMARTAI News: Congress, the White House, courts, elections, weather and disasters, with clear context on what happens next.',world:'World news and global affairs from SMARTAI News: diplomacy, summits, Europe, Canada, Russia, Ukraine and China, explained with clear context.',security:'War and security news from SMARTAI News: conflicts, defense, cyberattacks, data breaches and threats, with what they mean for readers.',technology:'Technology and AI news from SMARTAI News: Google Gemini, Anthropic, OpenAI, Nvidia, outages and new launches, explained in plain English.',business:'Business and economy news from SMARTAI News: markets, stocks, IPOs, earnings, the Fed, inflation and jobs, with what it means for your money.',sports:'Sports news from SMARTAI News: NFL, NBA, MLB, soccer, rugby and more, with results, injuries, transfers and what comes next for each team.'};
const policyLinks='<a href="/about/">About</a> · <a href="/contact/">Contact</a> · <a href="/editorial-policy/">Editorial &amp; Corrections</a> · <a href="/privacy/">Privacy Policy</a> · <a href="/terms/">Terms of Use</a>';
const shell=(title,body,extra='',includeAds=true)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | SMARTAI News</title><link rel="stylesheet" href="/article.css">${brandIdentityHead}${extra}${includeAds?adsenseHead:''}${bbcBreakingHead}${ownerShieldScript}</head><body><a class="skip" href="#main">Skip to content</a><header class="wrap"><a href="/" style="justify-self:start;font:700 11px Arial;letter-spacing:.8px;color:#555">‹ HOME</a><a class="brand brand-has-logo" href="/" aria-label="SMARTAI News"><img class="brand-logo" src="${brandLogoUrl}" alt="SMARTAI News" width="436" height="372" decoding="async"></a><a href="/articles/" style="justify-self:end;font:700 11px Arial;color:#b80000">All articles →</a></header><nav><div class="wrap"><div id="navlinks" style="display:flex;flex-wrap:wrap;gap:18px"><a href="/">Home</a><a href="/us-news/">US News</a><a href="/world/">World</a><a href="/security/">War &amp; Security</a><a href="/technology/">Technology</a><a href="/business/">Business</a><a href="/sports/">Sports</a><a href="/africa/">Africa</a><a href="/articles/">All Articles</a></div></div></nav><main class="wrap" id="main">${body}</main><footer><div class="wrap"><a class="brand brand-has-logo" href="/" aria-label="SMARTAI News"><img class="brand-logo footer-logo" src="${brandLogoUrl}" alt="SMARTAI News" width="436" height="372" loading="lazy" decoding="async"></a><p>SMARTAI News editorial publication</p><p>${policyLinks}</p><a href="#main">Back to top ↑</a></div></footer></body></html>`;
const publicationPages=JSON.parse(await fs.readFile('content/pages.json','utf8'));
for(const page of publicationPages){
 if(!['about','contact','editorial-policy','privacy','terms'].includes(page.slug))throw Error('Unexpected policy slug');
 await fs.mkdir(`${dest}/${page.slug}`,{recursive:true});
 await fs.writeFile(`${dest}/${page.slug}/index.html`,shell(page.title,`<article class="article-body" style="max-width:800px;margin:32px auto 64px"><h1>${esc(page.title)}</h1>${md.render(page.body)}</article>`,`<meta name="robots" content="index,follow"><link rel="canonical" href="${origin}/${page.slug}/">${socialMeta(page.title+' | SMARTAI News',pageDescriptions[page.slug]||page.title,`${origin}/${page.slug}/`)}`));
}
// Author page — single named author (Faruk Olayiwola). Built from content/authors.json
// so the Person schema, byline links and page stay in sync with one source of truth.
for(const au of authorProfiles){
 const slug=au.url.replace(/^\/|\/$/g,'').split('/').pop();
 const authorArticles=articles.filter(a=>a.author===au.name).sort((x,y)=>y.date.localeCompare(x.date));
 const li=a=>`<li style="padding:14px 0;border-bottom:1px solid #e6e6e6"><a href="/articles/${a.slug}/" style="font:700 17px/1.35 Georgia,serif;color:#16181d;text-decoration:none">${esc(a.title)}</a><div style="font:12px Arial;color:#666;margin-top:5px">${esc(a.sectionLabel)} · ${new Date(a.date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}</div></li>`;
 const personSchema={'@context':'https://schema.org','@type':'Person',name:au.name,jobTitle:au.role,description:au.short_bio,url:`${origin}${au.url}`,worksFor:{'@type':'NewsMediaOrganization',name:'SMARTAI News',url:origin+'/'},knowsAbout:['Artificial intelligence','Technology','AI pricing','Fact checking','Semiconductor industry'],...(au.sameAs?.length?{sameAs:au.sameAs}:{})};
 const bodyHtml=`<div class="breadcrumbs">SMARTAI NEWS / ${esc(au.name.toUpperCase())}</div>
<div style="display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;margin:18px 0 8px">
<div style="width:112px;height:112px;border-radius:50%;background:#1f3864;color:#fff;display:flex;align-items:center;justify-content:center;font:800 40px/1 Georgia,serif;flex-shrink:0;overflow:hidden">${au.image?`<img src="${esc(au.image)}" alt="${esc(au.name)}" width="112" height="112" style="width:100%;height:100%;object-fit:cover;display:block">`:"FO"}</div>
<div style="flex:1;min-width:240px"><h1 style="margin:0 0 6px">${esc(au.name)}</h1>
<p style="font:600 14px/1.5 Arial;color:#b50920;margin:0 0 12px">${esc(au.role)}</p>
${(au.bio||[au.short_bio]).map(p=>`<p style="font:17px/1.7 Georgia,serif;color:#333;margin:0 0 14px">${esc(p)}</p>`).join('')}
${au.education?`<p style="font:14px/1.6 Arial;color:#555;margin:0 0 4px"><strong>Education:</strong> ${esc(au.education)}. ${esc(au.experience)}.</p>`:''}
${(au.links||[]).map(l=>`<p style="margin:12px 0 0"><a href="${esc(l.url)}" rel="me noopener" target="_blank" style="font:700 14px Arial;color:#b50920;text-decoration:underline">${esc(l.label)} ↗</a></p>`).join('')}</div></div>
${(au.sections||[]).map(sec=>`<h2 style="margin-top:32px">${esc(sec.heading)}</h2>${sec.paras.map(p=>`<p>${esc(p)}</p>`).join('')}`).join('')}
<h2 style="margin-top:32px">Articles by ${esc(au.name)}</h2>
<ul style="list-style:none;padding:0;margin:0">${authorArticles.map(li).join('')||'<li style="color:#666">No articles published yet.</li>'}</ul>`;
 await fs.mkdir(`${dest}/authors/${slug}`,{recursive:true});
 await fs.writeFile(`${dest}/authors/${slug}/index.html`,shell(`${au.name}, author`,bodyHtml,`<meta name="robots" content="index,follow"><link rel="canonical" href="${origin}${au.url}">${socialMeta(`${au.name}, author at SMARTAI News`,au.short_bio,`${origin}${au.url}`)}<script type="application/ld+json">${json(personSchema)}</script>`));
}

// Drop the duplicate og:site_name (brandIdentityHead already provides one).
const dedupeSiteName=html=>html.replace('<meta content="SMARTAI News" property="og:site_name"/>','');
for(const a of articles){
 const pool=articles.filter(b=>b.slug!==a.slug&&b.editorial_approved===true&&b.indexable===true&&(a.section==='africa'||b.section!=='africa'));
 const sameSec=pool.filter(b=>b.section===a.section);
 const diffSec=pool.filter(b=>b.section!==a.section);
 const mapItem=({slug,title,seo_title,summary,sectionLabel,image,image_alt,image_credit})=>({slug,title,seo_title,summary,sectionLabel,image,image_alt,image_credit});
 const w1=[...sameSec,...diffSec].slice(0,3);
 const used1=new Set(w1.map(x=>x.slug));
 const w2=[...diffSec.filter(x=>!used1.has(x.slug)),...sameSec.filter(x=>!used1.has(x.slug))].slice(0,3);
 const used12=new Set([...used1,...w2.map(x=>x.slug)]);
 const side=[...sameSec.filter(x=>!used12.has(x.slug)),...diffSec.filter(x=>!used12.has(x.slug))].slice(0,3);
 const related=side.length?side:w1;
 a.midRelated1=w1.map(mapItem);
 a.midRelated2=w2.map(mapItem);
 a.related=related.map(mapItem);
 a.brandLogo=brandLogoUrl;
 a.brandLogoDark=brandLogoDarkUrl;
 await fs.mkdir(`${dest}/articles/${a.slug}`,{recursive:true});await fs.writeFile(`${dest}/articles/${a.slug}/index.html`,dedupeSiteName(articlePage(a,brandIdentityHead+adsenseHead+bbcBreakingHead)));
}
await fs.mkdir(dest+'/articles',{recursive:true});
await fs.writeFile(dest+'/articles/index.html',shell('Latest articles',`<div class="breadcrumbs">SMARTAI NEWS / ARTICLES</div><section style="min-height:50vh"><h1>Latest articles</h1>${articles.length?articles.map(a=>`<article style="padding:24px 0;border-bottom:1px solid #ddd"><span class="eyebrow">${esc(a.sectionLabel)}</span><h2><a href="/articles/${a.slug}/">${esc(a.title)}</a></h2><p>${esc(a.summary)}</p><p>By ${esc(a.author)}</p></article>`).join(''):'<p>No articles have been published yet.</p>'}</section>`,`<meta name="robots" content="index,follow"><link rel="canonical" href="${origin}/articles/"><link rel="alternate" type="application/rss+xml" title="SMARTAI News" href="${origin}/rss.xml">${socialMeta('Latest Articles | SMARTAI News','All the latest articles from SMARTAI News: breaking US news, world affairs, security, technology and AI, business and sports, newest first.',`${origin}/articles/`)}`));
// Retain the approved homepage verbatim: only add a clearly identified article-list link.
const rawHomeTemplate=await fs.readFile(dest+'/index.html','utf8');
let home=homepage(rawHomeTemplate,articles);
const homeTitle='SMARTAI News | Breaking US News, World Affairs & Global Context';
const homeDesc='Read SMARTAI News breaking reporting and global analysis across US news, world affairs, war and security, technology, business and sports.';
home=home.replace('</head>',`<link rel="canonical" href="${origin}/"><link rel="alternate" type="application/rss+xml" title="SMARTAI News" href="${origin}/rss.xml"></head>`);
if(!home.includes('href="/articles/"'))home=home.replace('</nav>','</nav><div style="max-width:1220px;margin:auto;padding:10px 30px;font:12px Arial"><a href="/articles/" style="color:#b80000">Read our published articles →</a></div>');
home=home.replace('<div class="footer-bottom">',`<div style="padding:18px 0">${policyLinks}</div><div class="footer-bottom">`);
// Launch cleanup applies only to the generated public homepage, not the design source or admin.
home=home.replace('<meta name="robots" content="noindex">','<meta name="robots" content="index,follow">');
home=home.replace(/<div class="preview">[\s\S]*?<\/div>/,'');
home=home.replace('Editorial policies and launch checks in progress.','Independent reporting. Clear editorial standards.');
home=home.replace(/<title>[^<]*<\/title>/,`<title>${esc(homeTitle)}</title>`);
home=home.replace('</head>',`${brandIdentityHead}<meta name="description" content="${esc(homeDesc)}"><meta property="og:type" content="website"><meta property="og:title" content="${esc(homeTitle)}"><meta property="og:description" content="${esc(homeDesc)}"><meta property="og:url" content="${origin}/"><meta property="og:image" content="${origin}/assets/smartai-news-icon-512.png"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">${json(homeWebsiteSchema)}</script><script type="application/ld+json">${json(homeOrgSchema)}</script>`+adsenseHead+bbcBreakingHead+ownerShieldScript+'</head>');
home=home.replace(/(<article class="story lead"[\s\S]*?<img[^>]*?)loading="lazy"/,'$1loading="eager" fetchpriority="high"');
for(const a of articles){
 const oldDate=new Date(a.date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const newDate=new Date(a.date).toLocaleDateString('en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'America/New_York'});
 home=home.split(`<time datetime="${a.date}">${oldDate}</time>`).join(`<time datetime="${a.date}">${newDate}</time>`);
}
await fs.writeFile(dest+'/index.html',stampHomeAssets(home));

// Generate dedicated indexable Category Hub pages (/us-news/, /world/, /security/, /technology/, /business/, /sports/)
for(const [secSlug,[secLabel]] of Object.entries(sections)){
 let catHtml=categoryPage(rawHomeTemplate,secSlug,secLabel,articles);
 const catStructured={'@context':'https://schema.org','@type':'CollectionPage',name:`${secLabel} | SMARTAI News`,description:sectionDescriptions[secSlug]||`Latest ${secLabel} reporting, breaking news, and analysis from SMARTAI News.`,url:`${origin}/${secSlug}/`,publisher:publisherSchema};
 catHtml=catHtml.replace('</head>',`${brandIdentityHead}<link rel="canonical" href="${origin}/${secSlug}/"><link rel="alternate" type="application/rss+xml" title="SMARTAI News${secSlug==='africa'?' – Africa & Diaspora':''}" href="${origin}/${secSlug==='africa'?'africa/':''}rss.xml">${socialMeta(`${secLabel} | SMARTAI News`,sectionDescriptions[secSlug]||`Latest ${secLabel} reporting, breaking news, and analysis from SMARTAI News.`,`${origin}/${secSlug}/`)}<script type="application/ld+json">${json(catStructured)}</script>`+adsenseHead+bbcBreakingHead+ownerShieldScript+'</head>');
 catHtml=catHtml.replace('<div class="footer-bottom">',`<div style="padding:18px 0">${policyLinks}</div><div class="footer-bottom">`);
 catHtml=catHtml.replace('<meta name="robots" content="noindex">','<meta name="robots" content="index,follow">');
 catHtml=catHtml.replace(/<div class="preview">[\s\S]*?<\/div>/,'');
 catHtml=catHtml.replace('Editorial policies and launch checks in progress.','Independent reporting. Clear editorial standards.');
 catHtml=catHtml.replace(/<title>[^<]*<\/title>/,`<title>${esc(secLabel)} | SMARTAI News</title>`);
 await fs.mkdir(`${dest}/${secSlug}`,{recursive:true});
 await fs.writeFile(`${dest}/${secSlug}/index.html`,stampHomeAssets(catHtml));
}

// Generate dedicated IN FOCUS Topic Hub pages (/topics/united-states/, /topics/china/, /topics/russia/, /topics/iran/, /topics/asia-pacific/, /topics/artificial-intelligence/)
const indexableTopicPaths=[];
for(const topic of inFocusTopics){
 const matched=matchTopicArticles(topic,articles);
 let topHtml=topicPage(rawHomeTemplate,topic,articles);
 const topicUrl=`${origin}/topics/${topic.slug}/`;
 const topicDesc=`Latest ${topic.label} news from SMARTAI News: breaking developments, key players, analysis and global context, updated as each story moves.`;
 const topicStructured={'@context':'https://schema.org','@type':'CollectionPage',name:`${topic.label} News & Analysis | SMARTAI News`,description:topicDesc,url:topicUrl,publisher:publisherSchema};
 topHtml=topHtml.replace('</head>',`${brandIdentityHead}<link rel="canonical" href="${topicUrl}"><link rel="alternate" type="application/rss+xml" title="SMARTAI News" href="${origin}/rss.xml">${socialMeta(`${topic.label} News & Analysis | SMARTAI News`,topicDesc,topicUrl)}<script type="application/ld+json">${json(topicStructured)}</script>`+adsenseHead+bbcBreakingHead+ownerShieldScript+'</head>');
 topHtml=topHtml.replace('<div class="footer-bottom">',`<div style="padding:18px 0">${policyLinks}</div><div class="footer-bottom">`);
 topHtml=topHtml.replace('<meta name="robots" content="noindex">',`<meta name="robots" content="${matched.length?'index,follow':'noindex,follow'}">`);
 topHtml=topHtml.replace(/<div class="preview">[\s\S]*?<\/div>/,'');
 topHtml=topHtml.replace('Editorial policies and launch checks in progress.','Independent reporting. Clear editorial standards.');
 topHtml=topHtml.replace(/<title>[^<]*<\/title>/,`<title>${esc(topic.label)} News &amp; Analysis | SMARTAI News</title>`);
 await fs.mkdir(`${dest}/topics/${topic.slug}`,{recursive:true});
 await fs.writeFile(`${dest}/topics/${topic.slug}/index.html`,stampHomeAssets(topHtml));
 if(matched.length)indexableTopicPaths.push(`/topics/${topic.slug}/`);
}

const indexableArticles=articles.filter(a=>a.indexable===true&&!a.test_only);
const latestMod=indexableArticles.reduce((m,a)=>a.updated>m?a.updated:m,'');
const publicPages=['/','/articles/','/authors/faruk-olayiwola/',...Object.keys(sections).map(s=>'/'+s+'/'),...indexableTopicPaths,...publicationPages.map(p=>'/'+p.slug+'/')].map(p=>`<url><loc>${esc(origin+p)}</loc>${(p==='/'||p==='/articles/'||sections[p.slice(1,-1)]||p.startsWith('/topics/'))&&latestMod?`<lastmod>${latestMod}</lastmod>`:''}</url>`).join('');
const sitemap=publicPages+indexableArticles.map(a=>`<url><loc>${esc(a.url)}</loc><lastmod>${a.updated}</lastmod></url>`).join('');
await fs.writeFile(dest+'/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemap}</urlset>`);
const nowMs=Date.now(),newsWindowMs=48*60*60*1000;
const recentNews=indexableArticles.filter(a=>{const publishedMs=new Date(a.date).getTime();return publishedMs<=nowMs&&(nowMs-publishedMs)<=newsWindowMs}).slice(0,1000);
const newsEntries=recentNews.map(a=>`<url><loc>${esc(a.url)}</loc><lastmod>${a.updated}</lastmod><news:news><news:publication><news:name>SMARTAI News</news:name><news:language>en</news:language></news:publication><news:publication_date>${esc(a.date)}</news:publication_date><news:title>${esc(a.title)}</news:title></news:news></url>`).join('');
await fs.writeFile(dest+'/news-sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">${newsEntries}</urlset>`);
// ---- RSS feed (Flipboard RSS guidelines: dc:creator, enclosure image >=500px, description >=300 chars, full content) ----
const cdata=s=>'<![CDATA['+String(s).replace(/\]\]>/g,']]]]><![CDATA[>')+']]>';
const decodeEnt=s=>s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&');
const plainText=h=>decodeEnt(String(h).replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
const absoluteLinks=h=>String(h).replace(/(href|src)="\/(?!\/)/g,`$1="${origin}/`);
function jpegSize(buf){let i=2;while(i<buf.length){if(buf[i]!==0xFF){i++;continue}const m=buf[i+1];if(m>=0xC0&&m<=0xCF&&![0xC4,0xC8,0xCC].includes(m))return{height:buf.readUInt16BE(i+5),width:buf.readUInt16BE(i+7)};i+=2+buf.readUInt16BE(i+2)}return null}
function rssDescription(a){
 let text=String(a.summary||a.description).trim();
 if(text.length<300){
  const paras=[...a.html.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(m=>plainText(m[1])).filter(p=>p.length>40&&!/^Sources?:/i.test(p));
  for(const p of paras){if(text.length>=300)break;if(!text.includes(p.slice(0,40)))text+=' '+p}
 }
 return text;
}
async function rssImage(a){
 if(a.social_image){try{const sp=a.social_image.split('?')[0];const sb=await fs.readFile(path.join(dest,sp.slice(1)));const sd=jpegSize(sb)||{width:1200,height:630};return {url:origin+sp,type:'image/jpeg',length:sb.length,...sd};}catch{}}
 if(!a.image)return null;
 const base=a.image.split('?')[0];
 const name=path.basename(base).replace(/\.[a-z0-9]+$/i,'');
 const jpgPath=`/assets/rss/${name}.jpg`;
 try{
  const buf=await fs.readFile(path.join(dest,jpgPath.slice(1)));
  const dim=jpegSize(buf)||{width:1200,height:675};
  return {url:origin+jpgPath,type:'image/jpeg',length:buf.length,...dim};
 }catch{
  const st=await fs.stat(path.join(dest,base.slice(1)));
  return {url:origin+a.image,type:'image/webp',length:st.size,width:a.image_width||1600,height:a.image_height||900};
 }
}
const lastActivity=a=>Math.max(Date.parse(a.date)||0,Date.parse(a.updated)||0);
const rssOrder=[...indexableArticles].filter(a=>a.section!=='africa').sort((x,y)=>lastActivity(y)-lastActivity(x));
const rssItemsFor=async list=>(await Promise.all(list.slice(0,30).map(async a=>{
 const img=await rssImage(a);
 const lead=img?`<figure><img src="${esc(img.url)}" alt="${esc(a.image_alt||a.title)}" width="${img.width}" height="${img.height}"/>${a.image_credit?`<figcaption>${esc(a.image_credit)}</figcaption>`:''}</figure>`:'';
 const media=img?`<enclosure url="${esc(img.url)}" length="${img.length}" type="${img.type}"/><media:content url="${esc(img.url)}" medium="image" type="${img.type}" width="${img.width}" height="${img.height}"/>`:'';
 return `<item><title>${esc(a.title)}</title><link>${esc(a.url)}</link><guid isPermaLink="true">${esc(a.url)}</guid><pubDate>${esc(new Date(a.date).toUTCString())}</pubDate><atom:updated>${esc(a.updated)}</atom:updated><dc:creator>${esc(a.author)}</dc:creator><category>${esc(a.sectionLabel)}</category><description>${esc(rssDescription(a))}</description><content:encoded>${cdata(lead+absoluteLinks(a.html))}</content:encoded>${media}</item>`;
}))).join('');
const rssItems=await rssItemsFor(rssOrder);
await fs.writeFile(dest+'/rss.xml',`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>SMARTAI News</title><link>${origin}/</link><description>Breaking US news, world affairs, security, technology, business and sports from SMARTAI News.</description><language>en-us</language><image><url>${origin}/assets/smartai-news-icon-512.png</url><title>SMARTAI News</title><link>${origin}/</link></image><atom:link href="https://pubsubhubbub.appspot.com/" rel="hub"/><atom:link href="${origin}/rss.xml" rel="self" type="application/rss+xml"/>${latestMod?`<lastBuildDate>${esc(new Date(latestMod).toUTCString())}</lastBuildDate>`:''}${rssItems}</channel></rss>`);
// Africa & Diaspora has its own feed so it never mixes into the US-focused main feed, Breaking bar or Up Next.
{
 const afList=[...indexableArticles].filter(a=>a.section==='africa').sort((x,y)=>lastActivity(y)-lastActivity(x));
 const afMod=afList.reduce((m,a)=>a.updated>m?a.updated:m,'');
 await fs.mkdir(dest+'/africa',{recursive:true});
 await fs.writeFile(dest+'/africa/rss.xml',`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>SMARTAI News – Africa &amp; Diaspora</title><link>${origin}/africa/</link><description>${esc(sectionDescriptions.africa)}</description><language>en</language><image><url>${origin}/assets/smartai-news-icon-512.png</url><title>SMARTAI News – Africa &amp; Diaspora</title><link>${origin}/africa/</link></image><atom:link href="https://pubsubhubbub.appspot.com/" rel="hub"/><atom:link href="${origin}/africa/rss.xml" rel="self" type="application/rss+xml"/>${afMod?`<lastBuildDate>${esc(new Date(afMod).toUTCString())}</lastBuildDate>`:''}${await rssItemsFor(afList)}</channel></rss>`);
}
await fs.writeFile(dest+'/schedule-manifest.json',JSON.stringify({generatedAt:new Date().toISOString(),articleCount:indexableArticles.length,heldArticles,latestArticles:indexableArticles.slice(0,10).map(a=>({url:a.url,section:a.section,date:a.date,updated:a.updated}))}));
const indexNowKey='8f4a2c91e7b04d63a5c8192e0f3b7d4a';
await fs.writeFile(`${dest}/${indexNowKey}.txt`,indexNowKey);
await fs.writeFile(dest+'/ads.txt','google.com, pub-7562364456725440, DIRECT, f08c47fec0942fa0\n');
await fs.writeFile(dest+'/_redirects','/privacy-policy /privacy/ 301\n/privacy-policy/ /privacy/ 301\n/corrections /editorial-policy/ 301\n/corrections/ /editorial-policy/ 301\n/terms-of-use /terms/ 301\n/terms-of-use/ /terms/ 301\n');
await fs.writeFile(dest+'/robots.txt',`User-agent: *\nDisallow: /admin/\nSitemap: ${origin}/sitemap.xml\nSitemap: ${origin}/news-sitemap.xml\nSitemap: ${origin}/rss.xml\n`);
let headers=await fs.readFile(dest+'/_headers','utf8').catch(()=>'/*\n  Cache-Control: no-cache\n');
headers+=`\n/favicon.ico\n  Cache-Control: public, max-age=86400\n/favicon-48x48.png\n  Cache-Control: public, max-age=86400\n/favicon-96x96.png\n  Cache-Control: public, max-age=86400\n/favicon-192x192.png\n  Cache-Control: public, max-age=86400\n/apple-touch-icon.png\n  Cache-Control: public, max-age=86400\n/ads.txt\n  Cache-Control: no-cache\n/sw.js\n  Cache-Control: no-store, no-cache, must-revalidate, max-age=0\n/manifest.json\n  Cache-Control: no-cache\n/schedule-manifest.json\n  Cache-Control: no-store, no-cache, must-revalidate, max-age=0\n  X-Robots-Tag: noindex, nofollow\n/news-sitemap.xml\n  Cache-Control: no-store, no-cache, must-revalidate, max-age=0\n/sitemap.xml\n  Cache-Control: no-store, no-cache, must-revalidate, max-age=0\n/rss.xml\n  Cache-Control: no-store, no-cache, must-revalidate, max-age=0\n  Link: <https://pubsubhubbub.appspot.com/>; rel="hub", <${origin}/rss.xml>; rel="self"\n/admin/*\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n`;await fs.writeFile(dest+'/_headers',headers);
// A top-level 404.html disables Cloudflare Pages SPA fallback for missing routes.
await fs.writeFile(dest+'/404.html',shell('Page not found',`<section style="min-height:50vh;max-width:760px;margin:50px auto"><span class="eyebrow">404</span><h1>Page not found</h1><p>This address is no longer available or does not exist. Older articles from our previous website have been retired.</p><p><a href="/">Visit the SMARTAI News homepage</a> or <a href="/articles/">browse our published articles</a>.</p></section>`,'<meta name="robots" content="noindex,follow">',false));
// GA4 (G-4E4MC6SCN9): inject into every public HTML page, just before </head> so the
// owner-shield script runs first and keeps owner visits out of analytics. /admin/ is skipped.
{
 const GA4_ID='G-4E4MC6SCN9';
 const ga4Head=`<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA4_ID}');</script>`;
 const walk=async d=>{const out=[];for(const e of await fs.readdir(d,{withFileTypes:true})){const p=`${d}/${e.name}`;if(e.isDirectory()){if(p===`${dest}/admin`)continue;out.push(...await walk(p));}else if(e.name.endsWith('.html'))out.push(p);}return out;};
 let ga4Count=0;
 for(const f of await walk(dest)){
  let h=await fs.readFile(f,'utf8');
  if(h.includes(GA4_ID)||!h.includes('</head>'))continue;
  const i=h.lastIndexOf('</head>');
  await fs.writeFile(f,h.slice(0,i)+ga4Head+h.slice(i));ga4Count++;
 }
 console.log(`GA4 ${GA4_ID} added to ${ga4Count} pages.`);
}
if(process.env.CF_PAGES==='1'){
 try{
  const freshUrls=Array.from(new Set(indexableArticles.slice(0,5).flatMap(a=>[a.url,`${origin}/${a.section}/`])));
  const pingRes=await fetch('https://smartaiintel-scheduler.olayiwolafaruk2011.workers.dev/on-deploy',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'SmartAIIntel-Pages-Build/2.0'},body:JSON.stringify({triggeredBy:'cf-pages-build',freshUrls}),signal:AbortSignal.timeout(4000)});
  console.log(`Queued 18s post-deploy Google WebSub + IndexNow push (HTTP ${pingRes.status}).`);
 }catch(e){
  console.log(`Post-deploy push hook skipped (${e.message}).`);
 }
}
console.log(`Built ${articles.length} approved articles into _site. No publication performed.`);
