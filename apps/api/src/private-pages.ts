import qrcode from "qrcode-generator";
import { getShopOrderForSheet } from "./orders.ts";
import type { PrismaClient, Prisma } from "./generated/prisma/client.ts";

const pageStyles = `
  :root{color-scheme:light;--ink:#20382c;--muted:#65766b;--line:#dedfd6;--paper:#fbfaf5;--green:#254637;--rust:#a14d32}
  *{box-sizing:border-box}
  body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
  main{width:min(760px,calc(100% - 32px));margin:clamp(24px,6vw,56px) auto}
  header{border-bottom:1px solid var(--line);padding-bottom:20px;margin-bottom:24px}
  h1,h2{font-family:Georgia,"Times New Roman",serif;font-weight:500;line-height:1.15;overflow-wrap:anywhere}
  h1{font-size:clamp(32px,6vw,48px);margin:0 0 8px}h2{font-size:25px;margin:0 0 16px}
  p{margin:8px 0}.muted{color:var(--muted);font-size:14px}
  .order{background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px;margin:16px 0}
  .order p{overflow-wrap:anywhere}
  .row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
  .status{display:inline-flex;align-items:center;border-radius:999px;background:#eaf0e9;color:var(--green);font-size:14px;font-weight:750;padding:5px 12px;text-transform:capitalize}
  .ingredients{padding-left:22px}.ingredients li{margin:9px 0;overflow-wrap:anywhere}.not-adjusted{display:block;color:var(--rust);font-size:12px;font-weight:700;text-transform:uppercase}
  label{display:block;font-weight:650;margin:12px 0 6px}
  input{font:inherit;min-height:46px;border:1px solid #aeb8ae;border-radius:8px;padding:8px 12px;width:100%}
  button{font:inherit;font-weight:700;min-height:48px;border:1px solid var(--green);border-radius:9px;background:var(--green);color:white;padding:9px 16px;cursor:pointer}
  button.secondary{background:transparent;color:var(--green)}
  button:hover:not(:disabled){filter:brightness(.94)}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #d65b37;outline-offset:3px}
  button:disabled{cursor:wait;opacity:.7}
  [role=alert]{color:#a13727}.price{font-size:clamp(24px,5vw,30px);font-weight:750}
  .empty{color:var(--muted);padding:24px;background:#fff;border:1px solid var(--line);border-radius:12px}
  .error-state{background:#fff;border:1px solid #e5c8be;border-radius:12px;padding:20px}
  .error-state p{margin:0 0 12px}
  .message:empty{display:none}
  .shop-actions{display:grid;gap:10px;margin-top:14px}
  .shop-actions button{width:100%}
  .price-form{display:grid;gap:8px;margin:14px 0 4px}
  .price-form label{margin:0}
  .price-form button{margin-top:4px;width:100%}
  .field-error{font-size:14px;margin:0}
  .order-actions{display:grid;gap:10px;margin-top:18px}
  .order-actions button{width:100%}
  .qr-code{border:1px solid var(--line);border-radius:12px;margin:24px auto 0;padding:12px;width:max-content;max-width:100%}
  .qr-code svg{display:block;width:min(160px,52vw);height:auto;aspect-ratio:1}
  .dashboard-header{display:flex;align-items:flex-end;justify-content:space-between;gap:20px}
  .dashboard-period{display:grid;gap:6px;min-width:150px}
  .dashboard-period label{margin:0}
  .dashboard-period select{font:inherit;min-height:46px;border:1px solid #aeb8ae;border-radius:8px;background:white;padding:8px 12px}
  .dashboard-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:20px 0}
  .dashboard-card,.dashboard-section{background:white;border:1px solid var(--line);border-radius:14px;padding:18px}
  .dashboard-card p{margin:0}
  .dashboard-card-label{color:var(--muted);font-size:14px}
  .dashboard-value{font-size:clamp(27px,5vw,36px);font-weight:750;line-height:1.2;margin:7px 0!important;overflow-wrap:anywhere}
  .dashboard-detail{color:var(--muted);font-size:13px}
  .dashboard-section{margin:18px 0}
  .dashboard-section h2{margin:0 0 14px}
  .status-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
  .status-card{border-radius:10px;background:#f6f5ef;padding:12px}
  .status-card span{display:block;color:var(--muted);font-size:13px;text-transform:capitalize}
  .status-card strong{font-size:22px}
  .recipe-list{list-style:none;margin:0;padding:0}
  .recipe-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;border-top:1px solid var(--line);padding:12px 0}
  .recipe-row:first-child{border-top:0;padding-top:0}
  .recipe-url{min-width:0;overflow-wrap:anywhere}
  .recipe-views{white-space:nowrap;font-weight:700}
  .dashboard-empty{padding:14px;background:#f6f5ef;border-radius:10px;color:var(--muted)}
  @media(max-width:600px){.dashboard-header{align-items:stretch;flex-direction:column;gap:12px}.dashboard-period{width:100%}.dashboard-grid{grid-template-columns:1fr;gap:9px}.dashboard-card{padding:15px}.dashboard-section{padding:16px}.status-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.dashboard-value{font-size:30px}}
  @media(max-width:600px){main{width:calc(100% - 24px)}.order{padding:18px}.row{flex-direction:column;gap:6px}}
  @media print{
    @page{size:A4;margin:16mm}
    body{background:white;color:#111;font-size:12pt}
    main{width:100%;margin:0}
    header{margin-bottom:16pt}
    button{display:none!important}
    .print-sheet{break-inside:avoid}
    .qr-code{margin:20pt 0 0;border:0;padding:0}
    .qr-code svg{width:130px}
  }
`;

function pageDocument(title: string, content: string, script: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>${pageStyles}</style>
</head>
<body><main>${content}</main><script>${script}</script></body>
</html>`;
}

export function renderShopPage(): string {
  const content = `
    <header>
      <p class="muted">COOKSY · PRIVATE SHOP PAGE</p>
      <h1>Incoming orders</h1>
      <p class="muted">Review each request, set a total, or decline it.</p>
    </header>
    <p id="message" class="message" role="status" aria-live="polite"></p>
    <section id="orders" aria-label="Orders" aria-busy="true"></section>`;
  const script = `
    const token=location.hash.slice(1);
    const root=document.querySelector("#orders");
    const message=document.querySelector("#message");
    const money=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
    function element(tag,text,className){
      const node=document.createElement(tag);
      if(text!==undefined)node.textContent=text;
      if(className)node.className=className;
      return node;
    }
    function button(label,action,secondary=false){
      const node=element("button",label,secondary?"secondary":"");
      node.type="button";
      node.addEventListener("click",action);
      return node;
    }
    function errorText(error){
      if(error instanceof TypeError)return "Could not reach the shop. Check your connection and try again.";
      return error instanceof Error?error.message:"The request could not be completed. Try again.";
    }
    async function request(url,options={}){
      const response=await fetch(url,{...options,headers:{"x-shop-token":token,...options.headers}});
      let body;
      try{
        body=await response.json();
      }catch{
        throw new Error("The shop response could not be read. Try again.");
      }
      if(!response.ok)throw new Error(body.error||"The request failed. Try again.");
      return body;
    }
    function showLoadError(error){
      message.setAttribute("role","alert");
      message.textContent="Orders could not be loaded.";
      const box=element("div",undefined,"error-state");
      box.append(element("p",errorText(error)));
      box.append(button("Try again",()=>void load()));
      root.append(box);
    }
    async function act(orderId,action,body,trigger,fieldError){
      const label=trigger.textContent;
      trigger.disabled=true;
      trigger.textContent="Saving…";
      message.setAttribute("role","status");
      message.textContent="Updating order…";
      if(fieldError)fieldError.textContent="";
      try{
        await request("/v1/shop/orders/"+orderId+"/"+action,{
          method:"POST",
          ...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})
        });
        const refreshed=await load(false);
        message.textContent=refreshed?"Order updated.":"Order updated, but the list could not refresh. Try again.";
      }catch(error){
        const text=errorText(error);
        message.setAttribute("role","alert");
        message.textContent=text;
        if(fieldError)fieldError.textContent=text;
      }finally{
        if(trigger.isConnected){
          trigger.disabled=false;
          trigger.textContent=label;
        }
      }
    }
    async function printSheet(orderId,trigger){
      const printWindow=window.open("about:blank","_blank");
      if(!printWindow){
        message.textContent="Allow pop-ups to open the print sheet.";
        return;
      }
      trigger.disabled=true;
      trigger.textContent="Preparing sheet…";
      message.setAttribute("role","status");
      message.textContent="Preparing the print sheet…";
      try{
        const response=await fetch("/v1/shop/orders/"+orderId+"/sheet",{
          headers:{"x-shop-token":token}
        });
        const html=await response.text();
        if(!response.ok)throw new Error("Could not prepare the print sheet. Try again.");
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        message.textContent="Print sheet opened in a new tab.";
      }catch(error){
        printWindow.close();
        message.setAttribute("role","alert");
        message.textContent=errorText(error);
      }finally{
        trigger.disabled=false;
        trigger.textContent="Print order sheet";
      }
    }
    function renderOrder(order){
      const card=element("article",undefined,"order");
      const top=element("div",undefined,"row");
      top.append(element("h2",order.recipeName),element("span",order.status,"status"));
      card.append(top);
      card.append(element("p","From "+(order.name||"Personal details deleted")));
      if(order.pricePaise!==null)card.append(element("p",money.format(order.pricePaise/100),"price"));
      const actions=element("div",undefined,"shop-actions");
      if(order.status==="requested"){
        const form=element("form",undefined,"price-form");
        const inputId="price-"+order.id;
        const label=element("label","Total price (₹)");
        label.htmlFor=inputId;
        const input=element("input");
        input.id=inputId;
        input.type="number";
        input.inputMode="decimal";
        input.min="0.01";
        input.step="0.01";
        input.required=true;
        input.placeholder="For example, 250.00";
        input.setAttribute("aria-describedby",inputId+"-error");
        const fieldError=element("p",undefined,"field-error");
        fieldError.id=inputId+"-error";
        fieldError.setAttribute("role","alert");
        const setPrice=element("button","Set total price");
        setPrice.type="submit";
        form.append(label,input,fieldError,setPrice);
        form.addEventListener("submit",event=>{
          event.preventDefault();
          void act(order.id,"price",{priceRupees:input.value},setPrice,fieldError);
        });
        card.append(form);
        const reject=button("Reject order",()=>void act(order.id,"reject",undefined,reject),true);
        actions.append(reject);
      }
      if(order.status==="accepted"){
        let deliver;
        deliver=button("Mark delivered",()=>void act(order.id,"deliver",undefined,deliver));
        actions.append(deliver);
      }
      const print=button("Print order sheet",()=>void printSheet(order.id,print),true);
      actions.append(print);
      card.append(actions);
      if(order.phone)card.append(element("p","Phone: "+order.phone));
      if(order.address)card.append(element("p","Address: "+order.address));
      card.append(element("p","Servings: "+order.servings));
      const recipe=element("p");
      recipe.append(element("strong","Recipe: "),document.createTextNode(order.recipeUrl));
      card.append(recipe);
      const list=element("ul",undefined,"ingredients");
      for(const item of order.ingredients){
        const row=element("li",item.text);
        if(item.notAdjusted)row.append(element("span","Not adjusted","not-adjusted"));
        list.append(row);
      }
      card.append(list);
      root.append(card);
    }
    async function load(announce=true){
      root.replaceChildren();
      root.setAttribute("aria-busy","true");
      if(announce){
        message.setAttribute("role","status");
        message.textContent="Loading orders…";
        root.append(element("p","Loading orders…","empty"));
      }
      try{
        const data=await request("/v1/shop/orders");
        if(!Array.isArray(data.orders))throw new Error("The order list could not be read. Try again.");
        if(announce)message.textContent="";
        root.replaceChildren();
        if(!data.orders.length){
          root.append(element("p","No orders yet. New requests will appear here.","empty"));
          return true;
        }
        for(const order of data.orders)renderOrder(order);
        return true;
      }catch(error){
        message.textContent=errorText(error);
        showLoadError(error);
        return false;
      }finally{
        root.setAttribute("aria-busy","false");
      }
    }
    void load();`;
  return pageDocument("Cooksy · Incoming orders", content, script);
}

export function renderOrderPage(): string {
  const content = `
    <header>
      <p class="muted">COOKSY · YOUR PRIVATE ORDER LINK</p>
      <h1 id="recipe">Order update</h1>
      <p id="website" class="muted"></p>
    </header>
    <section class="order">
      <p class="muted">Order status</p>
      <p id="status" class="status" aria-live="polite">Loading your order…</p>
      <p id="price-label" class="muted" hidden>Total from the shop</p>
      <p id="price" class="price"></p>
      <p id="message" role="status" aria-live="polite"></p>
      <div id="actions" class="order-actions"></div>
    </section>`;
  const script = `
    const token=location.hash.slice(1);
    const money=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
    const statusNode=document.querySelector("#status");
    const actions=document.querySelector("#actions");
    const message=document.querySelector("#message");
    function element(tag,text,className){
      const node=document.createElement(tag);
      if(text!==undefined)node.textContent=text;
      if(className)node.className=className;
      return node;
    }
    function button(label,action,secondary=false){
      const node=element("button",label,secondary?"secondary":"");
      node.type="button";
      node.addEventListener("click",action);
      return node;
    }
    function errorText(error){
      if(error instanceof TypeError)return "Could not reach the order service. Check your connection and try again.";
      return error instanceof Error?error.message:"The order could not be updated. Try again.";
    }
    async function request(url,options={}){
      const response=await fetch(url,{
        ...options,
        headers:{"x-order-token":token,...options.headers}
      });
      let body;
      try{
        body=await response.json();
      }catch{
        throw new Error("The order response could not be read. Try again.");
      }
      if(!response.ok)throw new Error(body.error||"The request failed. Try again.");
      return body;
    }
    async function load(announce=true){
      if(announce){
        statusNode.textContent="Loading your order…";
        message.setAttribute("role","status");
        message.textContent="";
      }
      try{
        const order=await request("/v1/orders");
        document.querySelector("#recipe").textContent=order.recipeName;
        document.querySelector("#website").textContent=order.websiteName;
        statusNode.textContent=order.status;
        document.querySelector("#price-label").hidden=order.pricePaise===null;
        document.querySelector("#price").textContent=order.pricePaise===null
          ?""
          :money.format(order.pricePaise/100);
        actions.replaceChildren();
        if(order.status==="priced"){
          let accept;
          accept=button("Accept price",()=>void act("accept",accept));
          const cancel=button("Cancel order",()=>void act("cancel",cancel),true);
          actions.append(accept,cancel);
        }
        if(order.status==="requested"){
          let cancel;
          cancel=button("Cancel order",()=>void act("cancel",cancel),true);
          actions.append(cancel);
        }
        return true;
      }catch(error){
        statusNode.textContent="Order unavailable";
        message.setAttribute("role","alert");
        message.textContent=errorText(error);
        actions.replaceChildren(button("Try again",()=>void load()));
        return false;
      }
    }
    async function act(name,trigger){
      const label=trigger.textContent;
      actions.querySelectorAll("button").forEach(node=>node.disabled=true);
      trigger.textContent="Updating…";
      message.setAttribute("role","status");
      message.textContent="Updating your order…";
      try{
        await request("/v1/orders/"+name,{method:"POST"});
        const refreshed=await load(false);
        message.setAttribute("role","status");
        message.textContent=refreshed
          ?"Your order is updated."
          :"Your order was updated, but its status could not be refreshed. Try again.";
      }catch(error){
        const text=errorText(error);
        await load(false);
        message.setAttribute("role","alert");
        message.textContent=text;
      }finally{
        if(trigger.isConnected){
          trigger.disabled=false;
          trigger.textContent=label;
        }
      }
    }
    void load();`;
  return pageDocument("Cooksy · Order update", content, script);
}

export function renderDashboardPage(): string {
  const content = `
    <header class="dashboard-header">
      <div>
        <p class="muted">COOKSY · PRIVATE SITE DASHBOARD</p>
        <h1 id="site-name">Site dashboard</h1>
        <p class="muted">Unique page views and orders for your site.</p>
      </div>
      <div class="dashboard-period">
        <label for="period">Reporting period</label>
        <select id="period">
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
      </div>
    </header>
    <p id="message" class="message" role="status" aria-live="polite">Loading dashboard…</p>
    <section id="metrics" class="dashboard-grid" aria-label="Activity metrics"></section>
    <p id="empty" class="dashboard-empty" hidden></p>
    <section class="dashboard-section" aria-labelledby="orders-heading">
      <h2 id="orders-heading">Orders by status</h2>
      <div id="orders" class="status-grid" aria-live="polite"></div>
    </section>
    <section class="dashboard-section" aria-labelledby="recipes-heading">
      <h2 id="recipes-heading">Top recipes</h2>
      <ol id="recipes" class="recipe-list"></ol>
    </section>`;
  const script = `
    const token=location.hash.slice(1);
    const period=document.querySelector("#period");
    const message=document.querySelector("#message");
    const metricsRoot=document.querySelector("#metrics");
    const ordersRoot=document.querySelector("#orders");
    const recipesRoot=document.querySelector("#recipes");
    const empty=document.querySelector("#empty");
    const statuses=["requested","priced","accepted","delivered","rejected","cancelled"];
    const numberFormat=new Intl.NumberFormat();
    function element(tag,text,className){
      const node=document.createElement(tag);
      if(text!==undefined)node.textContent=text;
      if(className)node.className=className;
      return node;
    }
    function metric(label,value,detail){
      const card=element("article",undefined,"dashboard-card");
      card.append(element("p",label,"dashboard-card-label"));
      card.append(element("p",value,"dashboard-value"));
      card.append(element("p",detail,"dashboard-detail"));
      return card;
    }
    function clearDashboard(){
      metricsRoot.replaceChildren();
      ordersRoot.replaceChildren();
      recipesRoot.replaceChildren();
      empty.hidden=true;
      empty.textContent="";
    }
    function render(data){
      document.querySelector("#site-name").textContent=data.siteName+" dashboard";
      const values=data.metrics;
      metricsRoot.append(
        metric("Page views",numberFormat.format(values.pageViews),"Unique page views"),
        metric("Opens",numberFormat.format(values.opens),"Unique page views with an open"),
        metric("Copy / share of opens",formatPercent(values.copySharePercent),numberFormat.format(values.copySharePageViews)+" unique page views · "+numberFormat.format(values.opens)+" opens")
      );
      for(const status of statuses){
        const card=element("div",undefined,"status-card");
        card.append(element("span",status),element("strong",numberFormat.format(data.orders[status])));
        ordersRoot.append(card);
      }
      if(data.topRecipes.length===0){
        recipesRoot.append(element("li","No tracked recipe views in this period.","dashboard-empty"));
      }else{
        for(const recipe of data.topRecipes){
          const row=element("li",undefined,"recipe-row");
          row.append(element("span",recipe.recipeUrl,"recipe-url"));
          row.append(element("span",numberFormat.format(recipe.pageViews),"recipe-views"));
          recipesRoot.append(row);
        }
      }
      const totalOrders=statuses.reduce((sum,status)=>sum+data.orders[status],0);
      if(values.pageViews===0&&values.opens===0&&values.copySharePageViews===0&&totalOrders===0){
        empty.textContent="No activity or orders during this period yet.";
        empty.hidden=false;
      }
    }
    function formatPercent(value){
      return new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value)+"%";
    }
    async function load(){
      clearDashboard();
      message.setAttribute("role","status");
      message.textContent="Loading dashboard…";
      period.disabled=true;
      try{
        const response=await fetch("/v1/dashboard?days="+encodeURIComponent(period.value),{
          headers:{"x-dashboard-token":token},
          cache:"no-store",
          credentials:"omit",
          referrerPolicy:"no-referrer"
        });
        let data;
        try{
          data=await response.json();
        }catch{
          throw new Error("The dashboard response could not be read. Try again.");
        }
        if(!response.ok)throw new Error(data.error||"The dashboard could not be loaded.");
        render(data);
        message.textContent="";
      }catch(error){
        message.setAttribute("role","alert");
        message.textContent=error instanceof TypeError
          ?"Could not reach the dashboard. Check your connection and try again."
          :error instanceof Error?error.message:"The dashboard could not be loaded. Try again.";
        const retry=element("button","Try again");
        retry.type="button";
        retry.addEventListener("click",()=>void load());
        metricsRoot.append(retry);
      }finally{
        period.disabled=false;
      }
    }
    period.addEventListener("change",()=>void load());
    void load();`;
  return pageDocument("Cooksy · Site dashboard", content, script);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

export async function renderPrintSheet(
  prisma: PrismaClient,
  shopToken: string,
  orderId: string,
): Promise<string> {
  const order = await getShopOrderForSheet(prisma, shopToken, orderId);
  const qr = qrcode(0, "M");
  qr.addData(order.recipeUrl);
  qr.make();
  const ingredients = (order.ingredients as Prisma.JsonArray)
    .map((value) => value as { text: string; notAdjusted: boolean })
    .map(
      (ingredient) =>
        `<li>${escapeHtml(ingredient.text)}${ingredient.notAdjusted ? ' <strong>(not adjusted)</strong>' : ""}</li>`,
    )
    .join("");
  const content = `
    <article class="print-sheet">
      <p>Hello ${escapeHtml(order.name ?? "there")},</p>
      <h1>${escapeHtml(order.recipeName)}</h1>
      <p>${escapeHtml(order.websiteName)}</p>
      <p>Servings: ${escapeHtml(order.servings)}</p>
      <ul>${ingredients}</ul>
      <div class="qr-code" role="img" aria-label="QR code for the recipe">${qr.createSvgTag(5, 2)}</div>
    </article>
    <button onclick="window.print()">Print sheet</button>`;
  return pageDocument(`${order.recipeName} · Order sheet`, content, "");
}
