/* BLAZING-WAY shared localization runtime.
 * Preferences are device-local in this prototype. Production must sync these
 * values to the authenticated account and load reviewed country packs.
 */
(function(){
"use strict";
const KEY=()=>{const requested=new URLSearchParams(location.search).get("app");const app=requested==="rider"?"rider":(/rider/i.test(location.pathname)?"rider":"customer");return "bw-global-settings:"+app;};
const translations={
en:{
"আপনার ভাষা, দেশ ও মুদ্রা নির্বাচন করুন":"Choose your language, country and currency","ভাষা খুঁজুন":"Search languages","App Language":"App Language","Country / দেশ":"Country","Currency / মুদ্রা":"Currency","Settings Save করুন":"Save Settings","কোন সার্ভিসটি প্রয়োজন?":"Which service do you need?","ওষুধ":"Medicine","বাজার":"Grocery","জরুরি পণ্য":"Emergency products","পণ্যের নাম, পরিমাণ ও বিবরণ":"Product name, quantity and details","ডেলিভারি ঠিকানা":"Delivery address","আপনার মোবাইল নম্বর":"Your phone number","অতিরিক্ত নির্দেশনা (ঐচ্ছিক)":"Additional instructions (optional)","অর্ডারের বিবরণ দেখুন":"Review order details","Rider Dashboard":"Rider Dashboard","কাছাকাছি Delivery Orders":"Nearby delivery orders","অর্ডার Accept (Demo)":"Accept order (Demo)","অর্ডার সম্পন্ন করার নিয়ম":"How to complete an order","আপনার সার্ভিস বেছে নিন":"Choose a service","🌐 Language & Country Settings":"🌐 Language & Country Settings"
},
bn:{
"Choose your language, country and currency":"আপনার ভাষা, দেশ ও মুদ্রা নির্বাচন করুন","Search languages":"ভাষা খুঁজুন","App Language":"অ্যাপের ভাষা","Country":"দেশ","Currency":"মুদ্রা","Save Settings":"সেটিংস সংরক্ষণ করুন","Which service do you need?":"কোন সার্ভিসটি প্রয়োজন?","Medicine":"ওষুধ","Grocery":"বাজার","Emergency products":"জরুরি পণ্য","Product name, quantity and details":"পণ্যের নাম, পরিমাণ ও বিবরণ","Delivery address":"ডেলিভারি ঠিকানা","Your phone number":"আপনার মোবাইল নম্বর","Additional instructions (optional)":"অতিরিক্ত নির্দেশনা (ঐচ্ছিক)","Review order details":"অর্ডারের বিবরণ দেখুন","Nearby delivery orders":"কাছাকাছি ডেলিভারি অর্ডার","How to complete an order":"অর্ডার সম্পন্ন করার নিয়ম","Choose a service":"আপনার সার্ভিস বেছে নিন"
},
es:{"Choose your language, country and currency":"Elige tu idioma, país y moneda","Search languages":"Buscar idiomas","App Language":"Idioma de la aplicación","Country":"País","Currency":"Moneda","Save Settings":"Guardar configuración","Which service do you need?":"¿Qué servicio necesitas?","Medicine":"Medicinas","Grocery":"Compras","Emergency products":"Productos de emergencia","Delivery address":"Dirección de entrega","Your phone number":"Tu número de teléfono","Review order details":"Revisar pedido","Rider Dashboard":"Panel del repartidor"},
fr:{"Choose your language, country and currency":"Choisissez votre langue, pays et devise","Search languages":"Rechercher des langues","App Language":"Langue de l’application","Country":"Pays","Currency":"Devise","Save Settings":"Enregistrer les paramètres","Which service do you need?":"De quel service avez-vous besoin ?","Medicine":"Médicaments","Grocery":"Courses","Emergency products":"Produits d’urgence","Delivery address":"Adresse de livraison","Your phone number":"Votre numéro de téléphone","Review order details":"Vérifier la commande","Rider Dashboard":"Tableau de bord du livreur"},
ar:{"Choose your language, country and currency":"اختر اللغة والبلد والعملة","Search languages":"ابحث عن اللغات","App Language":"لغة التطبيق","Country":"البلد","Currency":"العملة","Save Settings":"حفظ الإعدادات","Which service do you need?":"ما الخدمة التي تحتاجها؟","Medicine":"الأدوية","Grocery":"البقالة","Emergency products":"منتجات الطوارئ","Delivery address":"عنوان التوصيل","Your phone number":"رقم هاتفك","Review order details":"مراجعة الطلب","Rider Dashboard":"لوحة السائق"},
hi:{"Choose your language, country and currency":"अपनी भाषा, देश और मुद्रा चुनें","Search languages":"भाषाएँ खोजें","App Language":"ऐप की भाषा","Country":"देश","Currency":"मुद्रा","Save Settings":"सेटिंग सहेजें","Which service do you need?":"आपको कौन सी सेवा चाहिए?","Medicine":"दवाइयाँ","Grocery":"किराने का सामान","Emergency products":"आपातकालीन उत्पाद","Delivery address":"डिलीवरी का पता","Your phone number":"आपका फ़ोन नंबर","Review order details":"ऑर्डर देखें","Rider Dashboard":"राइडर डैशबोर्ड"},
ur:{"Choose your language, country and currency":"اپنی زبان، ملک اور کرنسی منتخب کریں","Search languages":"زبانیں تلاش کریں","App Language":"ایپ کی زبان","Country":"ملک","Currency":"کرنسی","Save Settings":"ترتیبات محفوظ کریں","Which service do you need?":"آپ کو کون سی سروس چاہیے؟","Medicine":"ادویات","Grocery":"گروسری","Emergency products":"ہنگامی اشیاء","Delivery address":"ترسیل کا پتہ","Your phone number":"آپ کا فون نمبر","Review order details":"آرڈر کا جائزہ لیں","Rider Dashboard":"رائیڈر ڈیش بورڈ"},
zh:{"Choose your language, country and currency":"选择您的语言、国家和货币","Search languages":"搜索语言","App Language":"应用语言","Country":"国家/地区","Currency":"货币","Save Settings":"保存设置","Which service do you need?":"您需要哪项服务？","Medicine":"药品","Grocery":"杂货","Emergency products":"应急用品","Delivery address":"配送地址","Your phone number":"您的电话号码","Review order details":"查看订单","Rider Dashboard":"骑手面板"},
ms:{"Choose your language, country and currency":"Pilih bahasa, negara dan mata wang","Search languages":"Cari bahasa","App Language":"Bahasa aplikasi","Country":"Negara","Currency":"Mata wang","Save Settings":"Simpan tetapan","Which service do you need?":"Perkhidmatan apa yang anda perlukan?","Medicine":"Ubat","Grocery":"Barangan dapur","Emergency products":"Barangan kecemasan","Delivery address":"Alamat penghantaran","Your phone number":"Nombor telefon anda","Review order details":"Semak pesanan","Rider Dashboard":"Papan pemuka penghantar"},
id:{"Choose your language, country and currency":"Pilih bahasa, negara, dan mata uang","Search languages":"Cari bahasa","App Language":"Bahasa aplikasi","Country":"Negara","Currency":"Mata uang","Save Settings":"Simpan pengaturan","Which service do you need?":"Layanan apa yang Anda butuhkan?","Medicine":"Obat","Grocery":"Belanja kebutuhan","Emergency products":"Produk darurat","Delivery address":"Alamat pengiriman","Your phone number":"Nomor telepon Anda","Review order details":"Tinjau pesanan","Rider Dashboard":"Dasbor kurir"},
pt:{"Choose your language, country and currency":"Escolha seu idioma, país e moeda","Search languages":"Pesquisar idiomas","App Language":"Idioma do aplicativo","Country":"País","Currency":"Moeda","Save Settings":"Salvar configurações","Which service do you need?":"De qual serviço você precisa?","Medicine":"Medicamentos","Grocery":"Mercearia","Emergency products":"Produtos de emergência","Delivery address":"Endereço de entrega","Your phone number":"Seu número de telefone","Review order details":"Revisar pedido","Rider Dashboard":"Painel do entregador"}
};
function get(){try{return JSON.parse(localStorage.getItem(KEY())||"{}")}catch(e){return {}}}
function translateTextNode(n,dict,base){
 if(!n||!n.parentElement||/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/i.test(n.parentElement.tagName))return;
 const raw=n.nodeValue,trim=raw.trim();if(!trim)return;
 let english=base[trim]||trim;
 if(english===trim){for(const catalog of Object.values(translations)){const match=Object.entries(catalog).find(([key,value])=>value===trim);if(match){english=match[0];break;}}}
 const translated=dict[english]||english;
 if(translated!==trim)n.nodeValue=raw.replace(trim,translated);
}
function apply(root){
 const p=get(),lang=p.language||"bn",dict=translations[lang]||translations.en,base=translations.en;
 document.documentElement.lang=lang;
 document.documentElement.dir=["ar","ur","fa","he","ps"].includes(lang)?"rtl":"ltr";
 const scope=root&&root.querySelectorAll?root:document;
 if(scope.matches&&scope.matches("[data-bw-i18n]")){const k=scope.getAttribute("data-bw-i18n");if(dict[k]&&scope.textContent!==dict[k])scope.textContent=dict[k]}
 scope.querySelectorAll("[data-bw-i18n]").forEach(el=>{const k=el.getAttribute("data-bw-i18n");if(dict[k]&&el.textContent!==dict[k])el.textContent=dict[k]});
 const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
 const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
 nodes.forEach(n=>translateTextNode(n,dict,base));
 scope.querySelectorAll("[data-bw-i18n-placeholder]").forEach(el=>{const k=el.getAttribute("data-bw-i18n-placeholder");if(dict[k])el.placeholder=dict[k]});
 scope.querySelectorAll("[data-bw-i18n-title]").forEach(el=>{const k=el.getAttribute("data-bw-i18n-title");if(dict[k])el.title=dict[k]});
}
window.BWGlobalSettings={get,apply,translations,save(value){localStorage.setItem(KEY(),JSON.stringify(value));apply()},formatMoney(amount,currency){try{return new Intl.NumberFormat(get().language||"en",{style:"currency",currency:currency||get().currency||"USD"}).format(amount)}catch(e){return String(amount)}}};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>apply());else apply();
// Translate content added later by order feeds and other dynamic screens.
if("MutationObserver" in window){
 const observer=new MutationObserver(records=>{
  const p=get(),lang=p.language||"bn",dict=translations[lang]||translations.en,base=translations.en;
  records.forEach(record=>{
   record.addedNodes.forEach(node=>{
    if(node.nodeType===Node.TEXT_NODE)translateTextNode(node,dict,base);
    else if(node.nodeType===Node.ELEMENT_NODE)apply(node);
   });
  });
 });
 const start=()=>{if(document.body)observer.observe(document.body,{childList:true,subtree:true});};
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
}
})();
