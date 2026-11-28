import {AppError} from './dockErrors';
export function geocodingEnabled(){return process.env.APP_ENV==='production' && Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim());}
export async function geocodeAddress(address:string, request:typeof fetch=fetch){
 if(!geocodingEnabled())throw new AppError('Address geocoding is not configured.',503);
 if(typeof address!=='string'||!address.trim()||address.length>2000)throw new AppError('Enter a valid address.');
 const query=new URLSearchParams({address:address.trim(),region:'us',key:process.env.GOOGLE_MAPS_API_KEY!.trim()});
 let response:Response,body:any;
 try{response=await request('https://maps.googleapis.com/maps/api/geocode/json?'+query,{signal:AbortSignal.timeout(10000),redirect:'error'});body=await response.json();}
 catch{throw new AppError('Google geocoding did not respond. Please retry.',503);}
 if(!response.ok||!['OK','ZERO_RESULTS'].includes(body.status))throw new AppError('Google geocoding is unavailable. Check API access, billing and quota.',503);
 const result=body.results?.[0];if(!result)throw new AppError('No matching address was found. Check the street, town and ZIP.');
 const {lat,lng}=result.geometry?.location||{};
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw new AppError('Google returned invalid coordinates.',503);
 return {latitude:lat,longitude:lng,formattedAddress:result.formatted_address||address};
}
