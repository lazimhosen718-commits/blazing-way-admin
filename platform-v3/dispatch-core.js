'use strict';

const SEARCH_RADIUS_METERS = Object.freeze({
  RIDE_BIKE: 200000,
  RIDE_CAR: 200000,
  FOOD: 200000,
  SOS: 200000
});
const OFFER_TIMEOUT_SECONDS = 30;
const DELIVERY_PROVIDER_TYPES = Object.freeze(['bike_driver','car_driver','general_rider','food_rider','parcel_rider']);
const RIDE_PROVIDER_TYPES = Object.freeze({ RIDE_BIKE: ['bike_driver'], RIDE_CAR: ['car_driver'] });
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
function radians(v){return v*Math.PI/180;}
function distanceMeters(a,b){
  const R=6371000, dLat=radians(b.latitude-a.latitude), dLon=radians(b.longitude-a.longitude);
  const x=Math.sin(dLat/2)**2+Math.cos(radians(a.latitude))*Math.cos(radians(b.latitude))*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.sqrt(x));
}
function validGps(p,nowMs){
  if(!p||!Number.isFinite(p.latitude)||p.latitude < -90||p.latitude>90||!Number.isFinite(p.longitude)||p.longitude < -180||p.longitude>180)return false;
  const age=nowMs-Date.parse(p.locationUpdatedAt);
  return Number.isFinite(age)&&age>=-30000&&age<=120000&&Number.isFinite(p.accuracyMeters)&&p.accuracyMeters>0&&p.accuracyMeters<=100;
}
function eligibleTypes(kind){
  if(RIDE_PROVIDER_TYPES[kind])return RIDE_PROVIDER_TYPES[kind];
  if(kind==='FOOD'||kind==='SOS')return DELIVERY_PROVIDER_TYPES;
  fail('invalid-argument','Unsupported dispatch kind');
}
function rankNearbyProviders({kind,customerLocation,providers,nowMs=Date.now()}){
  const types=eligibleTypes(kind);
  if(!validGps(customerLocation,nowMs))fail('failed-precondition','Customer GPS must be valid, recent and accurate within 100m');
  const radius=SEARCH_RADIUS_METERS[kind], eligible=[];
  for(const p of providers||[]){
    if(!p||p.status!=='approved'||p.online!==true||!types.includes(p.providerType)||!validGps(p,nowMs))continue;
    const distance=distanceMeters(customerLocation,p);
    if(distance<=radius)eligible.push({providerUid:p.uid,distanceMeters:Math.round(distance)});
  }
  eligible.sort((a,b)=>a.distanceMeters-b.distanceMeters||a.providerUid.localeCompare(b.providerUid));
  return eligible;
}
function startSequentialDispatch({kind,requestId,customerLocation,providers,nowMs=Date.now()}){
  const ranked=rankNearbyProviders({kind,customerLocation,providers,nowMs});
  if(!requestId)fail('invalid-argument','requestId required');
  return Object.freeze({
    requestId,kind,radiusMeters:SEARCH_RADIUS_METERS[kind],offerTimeoutSeconds:OFFER_TIMEOUT_SECONDS,
    status:ranked.length?'offered':'no_provider',
    candidateUids:Object.freeze(ranked.map(x=>x.providerUid)),
    distancesMeters:Object.freeze(Object.fromEntries(ranked.map(x=>[x.providerUid,x.distanceMeters]))),
    currentIndex:ranked.length?0:-1,
    offeredProviderUid:ranked.length?ranked[0].providerUid:null,
    offeredAt:ranked.length?new Date(nowMs).toISOString():null,
    nextOfferAt:ranked.length?new Date(nowMs+OFFER_TIMEOUT_SECONDS*1000).toISOString():null,
    acceptedBy:null
  });
}
function advanceSequentialDispatch(dispatch,{nowMs=Date.now()}={}){
  if(!dispatch||dispatch.status!=='offered')fail('failed-precondition','Dispatch is not waiting for an offer response');
  if(nowMs<Date.parse(dispatch.nextOfferAt))fail('failed-precondition','Current provider still has the 30-second offer window');
  const next=dispatch.currentIndex+1;
  if(next>=dispatch.candidateUids.length)return Object.freeze({...dispatch,status:'no_provider',offeredProviderUid:null,offeredAt:null,nextOfferAt:null});
  return Object.freeze({...dispatch,currentIndex:next,offeredProviderUid:dispatch.candidateUids[next],offeredAt:new Date(nowMs).toISOString(),nextOfferAt:new Date(nowMs+OFFER_TIMEOUT_SECONDS*1000).toISOString()});
}
function acceptSequentialOffer(dispatch,{providerUid,nowMs=Date.now()}={}){
  if(!dispatch||dispatch.status!=='offered'||dispatch.offeredProviderUid!==providerUid)fail('permission-denied','Only the currently invited provider can accept');
  if(nowMs>Date.parse(dispatch.nextOfferAt))fail('deadline-exceeded','Offer expired; advance dispatch before accepting');
  return Object.freeze({...dispatch,status:'accepted',acceptedBy:providerUid,acceptedAt:new Date(nowMs).toISOString(),offeredProviderUid:providerUid,nextOfferAt:null});
}
module.exports={SEARCH_RADIUS_METERS,OFFER_TIMEOUT_SECONDS,DELIVERY_PROVIDER_TYPES,RIDE_PROVIDER_TYPES,distanceMeters,rankNearbyProviders,startSequentialDispatch,advanceSequentialDispatch,acceptSequentialOffer};
