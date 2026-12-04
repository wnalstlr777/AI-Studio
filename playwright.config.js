import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./tests',
 testIgnore:'**/dashboard/**',
 timeout:45000,
 expect:{timeout:10000},
 retries:0,
 workers:1,
 reporter:[['list'],['html',{open:'never'}],...(process.env.GITHUB_ACTIONS?[['github']]:[])],
 use:{baseURL:process.env.SEA_URL||'https://wnalstlr777.github.io/Sea/',trace:'retain-on-failure',screenshot:'only-on-failure',launchOptions:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}},
 projects:[
  {name:'desktop',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900}}},
  {name:'mobile',use:{...devices['Pixel 7']}}
 ]
});
