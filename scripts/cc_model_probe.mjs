// Synthetic connectivity only. No messages, database access, or case text.
let ok=false;
for(const [model,provider] of [["gpt-4.1-mini","openai"],["gpt-4.1","openai"],["openai/gpt-4.1-mini","vercel"]]){
 if(provider==="vercel"&&ok)break;
 const key=provider==="openai"?process.env.OPENAI_API_KEY:process.env.VERCEL_OIDC_TOKEN;
 if(!key){console.log("CC_PROBE",model,"missing");continue}
 try{
 const r=await fetch(provider==="openai"?"https://api.openai.com/v1/chat/completions":"https://ai-gateway.vercel.sh/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({store:false,model,messages:[{role:"user",content:"Classify 'I need my kitchen walls retiled' as tiles or demolition. Return JSON."}],response_format:{type:"json_schema",json_schema:{name:"test",strict:true,schema:{type:"object",properties:{label:{type:"string",enum:["tiles","demolition"]}},additionalProperties:false,required:["label"]}}}}),signal:AbortSignal.timeout(18000)});
 const a=await r.json();const valid=!!(r.ok && JSON.parse(a.choices[0].message.content).label==="tiles");ok=ok||valid;
 console.log("CC_PROBE",model,r.status,valid?"structured_ok":String(a.error?.code||"unavailable").replace(/[^a-zA-Z_0-9]/g,"").slice(0,40));
 }catch{console.log("CC_PROBE",model,"no_response")}
}
if(!ok)throw Error("Model preflight failed. No promotion.");
