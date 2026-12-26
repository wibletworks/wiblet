// Synthetic package bytes only. No implementation, mailbox or credential.
export const capture=new Map([['plugin.json',Buffer.from(JSON.stringify({
  publisher:'example',id:'recorder',contract:1,version:'1.0.0',name:'Recorder',says:'Synthetic Test only.',
  needs:[],guides:['guides/use.md','guides/build.md'],settings:{sender:{type:'email',required:true}},
  provides:[{service:'email.transactional',major:1,sender:'sender',secret:'credential'}],
  secrets:{credential:{purpose:'Never set for this recorder.',use:'bearer',required:true,address:'sink'}},
  addresses:{sink:{method:'POST',url:'https://recorder.invalid/unused'}}
}))],['guides/use.md',Buffer.from('No delivery.')],['guides/build.md',Buffer.from('No executable code.')]]);
