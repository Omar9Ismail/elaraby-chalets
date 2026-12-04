;(function(){
var _ra=renderAuditLog;
renderAuditLog=function(){_ra.apply(this,arguments);try{if(!isAdminSession())return;var d=document.getElementById("auditLogContainer");if(!d||!d.parentNode)return;if(document.getElementById("auditClearBtn"))return;var hdr=d.parentNode.firstElementChild;var b=document.createElement("button");b.id="auditClearBtn";b.type="button";b.textContent="تصفير سجل النشاط";b.style.cssText="background:#b91c1c;color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:12px;cursor:pointer;font-family:inherit;";b.onclick=clearAuditLogManual;hdr.appendChild(b)}catch(e){console.error(e)}};
window.renderAuditLog=renderAuditLog;
})();
function applyClearAuditVisibility(){var a=isAdminSession();document.querySelectorAll(".js-clear-audit,#auditClearBtn").forEach(function(el){el.style.display=a?"":"none"})}
async function clearAuditLogManual(){
if(!isAdminSession()){showToast("للأدمن فقط");return}
var ov=document.createElement("div");ov.id="clearAuditOverlay";ov.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;";
ov.innerHTML='<div style="background:var(--card-bg,#1e293b);color:var(--text-main,#fff);max-width:380px;width:100%;border-radius:14px;padding:18px;direction:rtl;text-align:right;border:1px solid #b91c1c;"><h3 style="margin:0 0 8px;">⚠️ تصفير سجل النشاط</h3><p style="font-size:13px;line-height:1.7;margin:0 0 10px;">هيتم مسح كل سطور سجل النشاط نهائيًا ومينفعش ترجعها. الحجوزات والفلوس مش هتتأثر.<br>اكتب كلمة <b>تصفير</b> للتأكيد.</p><input id="clearAuditWord" autocomplete="off" style="width:100%;padding:9px;border-radius:8px;border:1px solid #64748b;box-sizing:border-box;margin-bottom:10px;font-family:inherit;"/><div style="display:flex;gap:8px;"><button id="clearAuditOk" type="button" disabled style="flex:1;background:#b91c1c;color:#fff;border:0;border-radius:8px;padding:9px;opacity:.5;font-family:inherit;cursor:pointer;">مسح السجل</button><button id="clearAuditCancel" type="button" style="flex:1;background:#475569;color:#fff;border:0;border-radius:8px;padding:9px;font-family:inherit;cursor:pointer;">إلغاء</button></div></div>';
document.body.appendChild(ov);
var inp=document.getElementById("clearAuditWord"),ok=document.getElementById("clearAuditOk");
inp.oninput=function(){var m=inp.value.trim()==="تصفير";ok.disabled=!m;ok.style.opacity=m?"1":".5"};
document.getElementById("clearAuditCancel").onclick=function(){ov.remove()};
ok.onclick=async function(){
if(!isAdminSession()||inp.value.trim()!=="تصفير"){return}
ok.disabled=true;
try{
await dbWrite("/elaraby_audit_log",null);
appDB.auditLog=[];
await dbWrite("/elaraby_audit_log/"+newAuditId(),makeAuditEntry("تم تصفير سجل النشاط بواسطة "+currentUser.fullName));
try{var fresh=await dbRead("/elaraby_audit_log");appDB.auditLog=Object.keys(fresh||{}).map(function(k){var o=fresh[k];o.id=o.id||k;return o}).sort(function(a,b){return (b.createdAt||0)-(a.createdAt||0)})}catch(e2){}
ov.remove();
try{renderAuditLog()}catch(e3){}
try{refreshAllUI()}catch(e4){}
showToast("تم تصفير سجل النشاط")
}catch(e){ov.remove();showToast("❌ تعذر التصفير: "+e.message)}
}
}
setInterval(function(){try{applyClearAuditVisibility()}catch(e){}},1500);

(function(){function inject(){try{if(!isAdminSession())return;document.querySelectorAll('button[onclick*="switchView(\'audit\')"]').forEach(function(b){if(b.parentNode.querySelector(".js-clear-audit"))return;var n=document.createElement("button");n.type="button";n.className="btn-submit js-clear-audit";n.style.cssText="background:#b91c1c;margin-top:8px;";n.textContent="تصفير سجل النشاط";n.onclick=clearAuditLogManual;b.parentNode.appendChild(n)})}catch(e){}}setInterval(inject,1500)})();
