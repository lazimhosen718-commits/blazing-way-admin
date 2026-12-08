(()=>{"use strict";
const APP_URL="https://lazimhosen718-commits.github.io/blazing-way-admin/";
if(document.getElementById("bwAppShareBar"))return;
const style=document.createElement("style");
style.textContent="#bwAppShareBar{position:fixed;z-index:2147482000;left:12px;right:12px;bottom:12px;display:flex;gap:8px;justify-content:center;max-width:520px;margin:auto;padding:8px;background:#ffffffed;border:1px solid #dbe3ef;border-radius:14px;box-shadow:0 5px 22px #0f172a30;backdrop-filter:blur(8px)}#bwAppShareBar button{flex:1;min-width:0;margin:0;padding:11px 8px;border:0;border-radius:9px;background:#1456a0;color:#fff;font:600 14px Arial,sans-serif;cursor:pointer}#bwAppShareBar button:last-child{background:#087443}#bwAppShareToast{position:fixed;z-index:2147483000;left:50%;bottom:76px;transform:translateX(-50%);background:#14213d;color:#fff;padding:10px 14px;border-radius:9px;font:13px Arial,sans-serif;display:none;max-width:90%;text-align:center}";
document.head.appendChild(style);
const bar=document.createElement("div");bar.id="bwAppShareBar";bar.setAttribute("aria-label","BLAZING-WAY app sharing");
const copy=document.createElement("button");copy.type="button";copy.textContent="🔗 সম্পূর্ণ App Link কপি";
const share=document.createElement("button");share.type="button";share.textContent="↗ Share App";
const toast=document.createElement("div");toast.id="bwAppShareToast";toast.setAttribute("role","status");
bar.append(copy,share);document.body.append(bar,toast);
let timer;
function notice(message){toast.textContent=message;toast.style.display="block";clearTimeout(timer);timer=setTimeout(()=>toast.style.display="none",2600);}
copy.addEventListener("click",async()=>{try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(APP_URL);}else{const field=document.createElement("textarea");field.value=APP_URL;field.style.position="fixed";field.style.opacity="0";document.body.appendChild(field);field.select();const ok=document.execCommand("copy");field.remove();if(!ok)throw new Error("copy failed");}notice("সম্পূর্ণ BLAZING-WAY App Link কপি হয়েছে।");}catch(e){notice("কপি হয়নি। Share App ব্যবহার করুন অথবা লিংকটি কপি করুন: "+APP_URL);}});
share.addEventListener("click",async()=>{try{if(navigator.share){await navigator.share({title:"BLAZING-WAY",text:"BLAZING-WAY-এর সম্পূর্ণ অ্যাপ খুলুন",url:APP_URL});}else if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(APP_URL);notice("শেয়ার সুবিধা নেই—App Link কপি হয়েছে।");}else{notice("এই লিংকটি শেয়ার করুন: "+APP_URL);}}catch(e){if(e&&e.name!=="AbortError")notice("শেয়ার করা যায়নি। App Link কপি বাটন ব্যবহার করুন।");}});
})();