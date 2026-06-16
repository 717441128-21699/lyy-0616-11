const { midpoint, generateKeyAfter, generateKeyBetween, generateKeyBefore } = require('./src/fractional');

console.log('=== 测试1：空列表连续追加10个 ===');
let pos = null;
let positions = [];
for (let i = 0; i < 10; i++) {
  pos = generateKeyAfter(pos);
  positions.push(pos);
  console.log(i+1, JSON.stringify(pos));
}
console.log('排序正确？', JSON.stringify(positions) === JSON.stringify([...positions].sort()));

console.log('\n=== 测试2：在中间插入 ===');
let between = [];
for (let i = 0; i < positions.length - 1; i++) {
  try {
    let b = generateKeyBetween(positions[i], positions[i+1]);
    between.push(b);
    console.log('between', JSON.stringify(positions[i]), 'and', JSON.stringify(positions[i+1]), '=>', JSON.stringify(b));
    console.log('  顺序正确？', positions[i] < b && b < positions[i+1]);
  } catch(e) {
    console.log('ERROR:', e.message);
  }
}

console.log('\n=== 测试3：在最前面插入 ===');
let first = generateKeyBefore(positions[0]);
console.log('before', JSON.stringify(positions[0]), '=>', JSON.stringify(first));
console.log('顺序正确？', first < positions[0]);

console.log('\n=== 测试4：在最后面继续追加 ===');
let last = generateKeyAfter(positions[positions.length-1]);
console.log('after', JSON.stringify(positions[positions.length-1]), '=>', JSON.stringify(last));
console.log('顺序正确？', last > positions[positions.length-1]);

console.log('\n=== 测试5：大量连续追加（100个） ===');
let bigPos = null;
let bigPositions = [];
let hasNull = false;
let hasEmpty = false;
for (let i = 0; i < 100; i++) {
  bigPos = generateKeyAfter(bigPos);
  if (bigPos == null) hasNull = true;
  if (bigPos === '') hasEmpty = true;
  bigPositions.push(bigPos);
}
console.log('100个都生成了？', bigPositions.length === 100);
console.log('有没有null？', hasNull);
console.log('有没有空字符串？', hasEmpty);
console.log('全部可比较？', JSON.stringify(bigPositions) === JSON.stringify([...bigPositions].sort()));
console.log('前5个：', bigPositions.slice(0, 5).map(x => JSON.stringify(x)).join(', '));
console.log('后5个：', bigPositions.slice(-5).map(x => JSON.stringify(x)).join(', '));

console.log('\n=== 测试6：先已有一些卡片，再连续往末尾追加 ===');
let existing = ['a', 'b', 'c', 'd'];
let cur = existing[existing.length-1];
let newPositions = [];
for (let i = 0; i < 20; i++) {
  cur = generateKeyAfter(cur);
  newPositions.push(cur);
}
console.log('新位置顺序正确？', JSON.stringify(newPositions) === JSON.stringify([...newPositions].sort()));
console.log('都比d大？', newPositions.every(p => p > 'd'));
console.log('前5个新位置：', newPositions.slice(0, 5));
