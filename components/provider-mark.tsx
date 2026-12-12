const marks:Record<string,{src:string;size:number}>={
 openai:{src:'/brands/openai.svg',size:23},
 anthropic:{src:'/brands/claude.svg',size:15},
 google:{src:'/brands/googlegemini.svg',size:15},
};

/** The provider name is shown beside the decorative brand mark. */
export function ProviderMark({provider}:{provider:string}){
 const mark=marks[provider];
 return mark?<img src={mark.src} alt="" aria-hidden="true" width={mark.size} height={mark.size} className="provider-mark"/>:null;
}
