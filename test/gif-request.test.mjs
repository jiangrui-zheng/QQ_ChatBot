import test from 'node:test'
import assert from 'node:assert/strict'
import {gifRequest} from '../src/gif-request.mjs'
import {normalize} from '../src/chat.mjs'
import {event} from './fixtures.mjs'

test('GIF commands map local effects to an edit of the supplied image',()=>{
  for(const [text,animation] of [
    ['动图 让这张表情包左右摇晃','shake'],['/gif 抖一下','shake'],['动图左右摇晃','shake'],
    ['把这张图做成动图，弹跳','bounce'],['本地动图 让它上下跳','bounce'],
    ['请帮我制作动图：旋转','spin'],['GIF旋转','spin'],
    ['做个动图，闪烁','pulse'],['动图 呼吸灯','pulse'],
    ['本地 GIF 轻微摇摆','sway'],['动图 让它左右摇摆','sway'],
    ['动图缩放','zoom'],['给我做一张动图，慢慢放大再缩小','zoom']
  ]){
    const request=gifRequest({text})
    assert.equal(request?.animation,animation,text)
    assert.equal(request.edit,true)
    assert.ok(request.prompt)
  }
})

test('character actions and explicitly requested AI GIFs pass only the motion prompt',()=>{
  for(const prompt of ['让图中的人物眨眨眼','让她眨一下眼睛','挥手','让小猫挥挥手','人物头发随风飘动','让发丝轻轻飘起来','让她眨眼，背景不要动']){
    assert.deepEqual(gifRequest({text:'动图 '+prompt}),{edit:true,animation:'ai',prompt})
  }
  const m=normalize({...event('1','<@!77> /Ai 动图：花瓣落下'),refMsgIdx:'idx2',
    msgElements:[{content:'动图 抖动'}]},'77')
  assert.deepEqual(gifRequest(m),{edit:true,animation:'ai',prompt:'花瓣落下'})
  assert.equal(gifRequest({text:'AI动图 眨眼再挥手，镜头缩小'}).animation,'ai')
})

test('unknown, mixed, negative and instructional requests do not authorise paid animation',()=>{
  for(const text of ['GIF','动图','AI动图','动图 帮助','动图怎么做','动图 眨眼可以吗？',
    '动图 如何让人物挥手','AI动图 眨眼要多少钱','AI动图 不要挥手','AI动图 先别做挥手','本地动图 眨眼',
    '动图 旋转再抖动','动图 眨眼和弹跳','动图 随便吧']){
    assert.equal(gifRequest({text})?.animation,'help',text)
  }
})

test('comments, quoted text, display names and still-image requests never trigger GIF commands',()=>{
  for(const text of ['','这个动图真好看','动图是什么','动图里的人在挥手','她眨眼了吗','可以制作 GIF 吗',
    'GIF89a','gift 眨眼','画图 挥手的小兔子','改图 变成笑脸','参考这张图，画一只猫']){
    assert.equal(gifRequest({text,name:'AI动图 挥手',quote:'动图 眨眼',ref:'idx1',hasImage:true}),undefined,text)
  }
})
