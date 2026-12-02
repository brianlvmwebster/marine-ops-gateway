export function productionOnly(){
 if(process.env.APP_ENV!=='production'||process.env.GOOGLE_CLOUD_PROJECT!=='marine-ops')throw new Error('Production environment required');
 if(process.env.FLOOT_DATABASE_URL||!process.env.DATABASE_URL||new URL(process.env.DATABASE_URL).pathname!=='/marine_ops_production')throw new Error('Separate production database required');
 if(process.env.PUBLIC_ORIGIN!=='https://lakeviewwebster.marineopstech.net')throw new Error('Canonical production origin required');
 if(process.env.LOGIN_ORIGIN&&process.env.LOGIN_ORIGIN!=='https://www.marineopstech.net')throw new Error('Unexpected login origin');
 if(process.env.ADMIN_ORIGIN&&process.env.ADMIN_ORIGIN!=='https://admin.marineopstech.com')throw new Error('Unexpected administration origin');
 if(process.env.VERIFICATION_ORIGIN&&!['https://marine-ops-production-914300457968.us-east1.run.app','https://marine-ops.web.app'].includes(process.env.VERIFICATION_ORIGIN))throw new Error('Unexpected verification origin');
 if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)throw new Error('Production session secret required');
 if(process.env.MICROSOFT_CLIENT_ID!=='4b08a629-065a-4e50-a273-809fe9cdf79f'||!process.env.MICROSOFT_PRIVATE_KEY||!process.env.MICROSOFT_CERTIFICATE_THUMBPRINT)throw new Error('Production Microsoft certificate required');
 if(process.env.CALENDAR_SYNC_DISABLED!=='true')throw new Error('Outlook must remain paused during migration');
}

// Firebase changes Host to the Cloud Run target and preserves the public host here.
// This header can only select an already allowlisted owned host, never an arbitrary origin.
export function productionRequestOrigin(request:Request){
 if(process.env.LOGIN_ORIGIN==='https://www.marineopstech.net'){const host='www.marineopstech.net';if(new URL(request.url).host===host||request.headers.get('x-forwarded-host')===host)return process.env.LOGIN_ORIGIN;}
 if(process.env.ADMIN_ORIGIN==='https://admin.marineopstech.com'){const host='admin.marineopstech.com';if(new URL(request.url).host===host||request.headers.get('x-forwarded-host')===host)return process.env.ADMIN_ORIGIN;}
 const verified=process.env.VERIFICATION_ORIGIN;
 if(verified){const host=new URL(verified).host;
  if(new URL(request.url).host===host||request.headers.get('x-forwarded-host')===host)return verified;
 }
 return process.env.PUBLIC_ORIGIN!;
}
