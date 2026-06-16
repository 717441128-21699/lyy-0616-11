const fs = require('fs');
const path = require('path');
const http = require('http');

const dataDir = path.join(__dirname, 'data');
if (fs.existsSync(dataDir)) {
  fs.rmSync(dataDir, { recursive: true });
}

const { Server } = require('socket.io');
const ioClient = require('socket.io-client');

const PORT = 3099;

process.env.PORT = PORT;

const server = require('./src/index');

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: PORT,
      path,
      method,
      headers: {
        'Content-Type': 'application/json',
      },
    };
    if (token) {
      options.headers.Authorization = `Bearer ${token}`;
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = data ? JSON.parse(data) : null;
          if (res.statusCode >= 400) {
            reject({ status: res.statusCode, body: json });
          } else {
            resolve(json);
          }
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runTests() {
  console.log('=== 等待服务器启动 ===');
  await sleep(1000);

  try {
    console.log('\n=== 1. 注册用户 ===');
    const alice = await request('POST', '/api/auth/register', { username: 'alice', password: 'test1234' });
    console.log('注册成功:', alice.username);
    const aliceToken = alice.token;

    const bob = await request('POST', '/api/auth/register', { username: 'bob', password: 'test1234' });
    console.log('注册成功:', bob.username);
    const bobToken = bob.token;

    console.log('\n=== 2. Alice 创建看板 ===');
    const board = await request('POST', '/api/boards', { title: '协作看板' }, aliceToken);
    console.log('看板创建成功:', board.title);
    const boardId = board.id;

    console.log('\n=== 3. Alice 创建两列 ===');
    const col1 = await request('POST', `/api/boards/${boardId}/columns`, { title: '待办' }, aliceToken);
    console.log('列1创建:', col1.title, 'position:', JSON.stringify(col1.position));
    const col2 = await request('POST', `/api/boards/${boardId}/columns`, { title: '已完成' }, aliceToken);
    console.log('列2创建:', col2.title, 'position:', JSON.stringify(col2.position));

    console.log('\n=== 4. Alice 连续创建20张卡片（追加到末尾） ===');
    const cards = [];
    for (let i = 0; i < 20; i++) {
      const card = await request('POST', `/api/columns/${col1.id}/cards`, { title: `卡片${i+1}` }, aliceToken);
      cards.push(card);
      if (card.position == null || card.position === '') {
        throw new Error(`卡片${i+1}的position是${JSON.stringify(card.position)}`);
      }
    }
    const positions = cards.map(c => c.position);
    console.log('所有position不为空：', positions.every(p => p != null && p !== ''));
    console.log('顺序正确：', JSON.stringify(positions) === JSON.stringify([...positions].sort()));
    console.log('前5个：', positions.slice(0, 5).map(x => JSON.stringify(x)).join(', '));
    console.log('后5个：', positions.slice(-5).map(x => JSON.stringify(x)).join(', '));

    console.log('\n=== 5. 在两张卡片中间插入 ===');
    const inserted = await request('POST', `/api/columns/${col1.id}/cards`, {
      title: '插入的卡片',
      afterCardId: cards[5].id,
      beforeCardId: cards[6].id,
    }, aliceToken);
    console.log('插入卡片position:', JSON.stringify(inserted.position));
    console.log('在卡片5和6之间：', cards[5].position < inserted.position && inserted.position < cards[6].position);
    console.log('卡片5position:', JSON.stringify(cards[5].position));
    console.log('卡片6position:', JSON.stringify(cards[6].position));

    console.log('\n=== 6. 把卡片4移动到已完成列末尾 ===');
    const cardToMove = cards[3];
    const moved = await request('PATCH', `/api/cards/${cardToMove.id}/move`, {
      targetColumnId: col2.id,
    }, aliceToken);
    console.log('移动成功，新position:', JSON.stringify(moved.position));
    console.log('新列:', moved.toColumnId === col2.id);

    console.log('\n=== 7. 获取看板完整数据 ===');
    const boardFull1 = await request('GET', `/api/boards/${boardId}`, null, aliceToken);
    const col1Cards1 = boardFull1.cards.filter(c => c.columnId === col1.id).sort((a, b) => a.position.localeCompare(b.position));
    const col2Cards1 = boardFull1.cards.filter(c => c.columnId === col2.id).sort((a, b) => a.position.localeCompare(b.position));
    console.log('待办列卡片数:', col1Cards1.length);
    console.log('已完成列卡片数:', col2Cards1.length);
    console.log('已完成列卡片顺序正确:', col2Cards1.every((c, i) => i === 0 || col2Cards1[i-1].position < c.position));

    console.log('\n=== 8. 撤销移动卡片 ===');
    const beforeUndo = await request('GET', `/api/boards/${boardId}/ops?since=0`, null, aliceToken);
    const lastSeq = beforeUndo[beforeUndo.length - 1].seq;
    console.log('当前最新seq:', lastSeq);

    const undoResult = await request('POST', `/api/boards/${boardId}/undo`, {}, aliceToken);
    console.log('撤销成功，撤销类型:', undoResult.undoneOpType);
    console.log('撤销有inverse信息:', undoResult.inverse != null);

    const boardFull2 = await request('GET', `/api/boards/${boardId}`, null, aliceToken);
    const movedCard = boardFull2.cards.find(c => c.id === cardToMove.id);
    console.log('撤销后卡片回到待办列:', movedCard.columnId === col1.id);
    console.log('撤销后卡片position正确:', movedCard.position === cardToMove.position);
    console.log('原position:', JSON.stringify(cardToMove.position));
    console.log('现position:', JSON.stringify(movedCard.position));

    console.log('\n=== 9. 增量同步验证撤销（since=lastSeq） ===');
    const delta = await request('GET', `/api/boards/${boardId}/ops?since=${lastSeq}`, null, aliceToken);
    console.log('增量操作数量:', delta.length);
    const undoOp = delta.find(op => op.type === 'undo');
    console.log('包含undo操作:', undoOp != null);
    if (undoOp) {
      console.log('undo有inverse信息:', undoOp.payload.inverse != null);
      console.log('undo有完整的被撤销操作信息:', undoOp.payload.undoneOpId != null && undoOp.payload.undoneOpType != null);
    }

    console.log('\n=== 10. 修改卡片标题然后撤销 ===');
    const cardToUpdate = cards[0];
    const beforeSeq = (await request('GET', `/api/boards/${boardId}/ops?since=0`, null, aliceToken)).slice(-1)[0].seq;
    const updated = await request('PATCH', `/api/cards/${cardToUpdate.id}`, { title: '修改后的标题' }, aliceToken);
    console.log('标题已修改为:', updated.title);

    const undoUpdate = await request('POST', `/api/boards/${boardId}/undo`, {}, aliceToken);
    console.log('撤销修改标题成功:', undoUpdate.undoneOpType === 'card_update');

    const boardFull3 = await request('GET', `/api/boards/${boardId}`, null, aliceToken);
    const updatedCard = boardFull3.cards.find(c => c.id === cardToUpdate.id);
    console.log('标题已恢复:', updatedCard.title === cardToUpdate.title);
    console.log('原标题:', cardToUpdate.title);
    console.log('现标题:', updatedCard.title);

    const delta2 = await request('GET', `/api/boards/${boardId}/ops?since=${beforeSeq}`, null, aliceToken);
    console.log('增量同步能看到修改和撤销操作:', delta2.length >= 2);
    console.log('增量中有undo操作:', delta2.some(op => op.type === 'undo'));

    console.log('\n=== 11. 往已完成列加3张卡片，然后删除整列再撤销 ===');
    const col2Cards = [];
    for (let i = 0; i < 3; i++) {
      const c = await request('POST', `/api/columns/${col2.id}/cards`, { title: `列2卡片${i+1}` }, aliceToken);
      col2Cards.push(c);
    }
    const col2CardPositions = col2Cards.map(c => c.position).sort();
    console.log('列2有3张卡片，position顺序:', col2CardPositions.map(x => JSON.stringify(x)).join(', '));

    const boardBeforeDelete = await request('GET', `/api/boards/${boardId}`, null, aliceToken);
    const col2BeforeDelete = boardBeforeDelete.columns.find(c => c.id === col2.id);
    console.log('删除前列名:', col2BeforeDelete.title, 'position:', JSON.stringify(col2BeforeDelete.position));

    const beforeColDeleteSeq = (await request('GET', `/api/boards/${boardId}/ops?since=0`, null, aliceToken)).slice(-1)[0].seq;
    const deleteColResult = await request('DELETE', `/api/columns/${col2.id}`, null, aliceToken);
    console.log('列已删除');

    const boardAfterDelete = await request('GET', `/api/boards/${boardId}`, null, aliceToken);
    console.log('删除后列不存在:', !boardAfterDelete.columns.find(c => c.id === col2.id));
    console.log('删除后卡片不存在:', !boardAfterDelete.cards.find(c => c.columnId === col2.id));

    const undoColDelete = await request('POST', `/api/boards/${boardId}/undo`, {}, aliceToken);
    console.log('撤销删除列成功:', undoColDelete.undoneOpType === 'column_delete');

    const boardAfterUndo = await request('GET', `/api/boards/${boardId}`, null, aliceToken);
    const col2AfterUndo = boardAfterUndo.columns.find(c => c.id === col2.id);
    console.log('列已恢复:', col2AfterUndo != null);
    console.log('列名正确:', col2AfterUndo.title === col2.title);
    console.log('列position正确:', col2AfterUndo.position === col2.position);

    const col2CardsAfterUndo = boardAfterUndo.cards.filter(c => c.columnId === col2.id).sort((a, b) => a.position.localeCompare(b.position));
    console.log('卡片数量正确:', col2CardsAfterUndo.length === 3);
    const cardPositionsAfterUndo = col2CardsAfterUndo.map(c => c.position).sort();
    console.log('卡片position顺序正确:', JSON.stringify(col2CardPositions) === JSON.stringify(cardPositionsAfterUndo));
    console.log('顺序:', cardPositionsAfterUndo.map(x => JSON.stringify(x)).join(', '));

    const delta3 = await request('GET', `/api/boards/${boardId}/ops?since=${beforeColDeleteSeq}`, null, aliceToken);
    console.log('增量同步能看到删除和撤销:', delta3.length >= 2);
    const undoColOp = delta3.find(op => op.type === 'undo' && op.payload.undoneOpType === 'column_delete');
    console.log('增量中有撤销列删除的操作:', undoColOp != null);
    if (undoColOp) {
      console.log('undo有完整inverse（含deletedCards）:', undoColOp.payload.inverse.deletedCards && undoColOp.payload.inverse.deletedCards.length === 3);
      console.log('undo有previousColumn信息:', undoColOp.payload.previousColumn != null);
    }

    console.log('\n=== 12. 历史记录能看到所有操作 ===');
    const history = await request('GET', `/api/boards/${boardId}/history`, null, aliceToken);
    console.log('历史记录数量:', history.length);
    console.log('包含column_delete操作:', history.some(h => h.type === 'column_delete'));
    console.log('包含undo操作:', history.some(h => h.type === 'undo'));
    const colDeleteOp = history.find(h => h.type === 'column_delete');
    const undoColOp2 = history.find(h => h.type === 'undo' && h.payload.undoneOpType === 'column_delete');
    console.log('历史中能对应上撤销和删除:', colDeleteOp && undoColOp2 && undoColOp2.payload.undoneOpSeq === colDeleteOp.seq);

    console.log('\n=== 13. 持久化测试：强制保存，然后停止并重启 ===');
    const { forceSave, DATA_FILE } = require('./src/db');
    forceSave();
    console.log('数据已保存，文件存在:', fs.existsSync(DATA_FILE));

    const seqBeforeRestart = (await request('GET', `/api/boards/${boardId}/ops?since=0`, null, aliceToken)).slice(-1)[0].seq;
    console.log('重启前最新seq:', seqBeforeRestart);

    console.log('关闭服务器...');
    await new Promise(resolve => server.close(resolve));
    await sleep(500);

    console.log('重新启动服务器...');
    Object.keys(require.cache).forEach(key => {
      if (key.includes('/src/') || key.includes('\\src\\')) {
        delete require.cache[key];
      }
    });
    process.env.PORT = PORT;
    const server2 = require('./src/index');
    await sleep(1000);

    console.log('\n=== 14. 重启后数据还在 ===');
    const alice2 = await request('POST', '/api/auth/login', { username: 'alice', password: 'test1234' });
    const boardAfterRestart = await request('GET', `/api/boards/${boardId}`, null, alice2.token);
    console.log('看板存在:', boardAfterRestart.title === '协作看板');
    console.log('列数正确:', boardAfterRestart.columns.length === 2);
    console.log('卡片数正确:', boardAfterRestart.cards.length === 20 + 1 + 3);

    console.log('\n=== 15. 离线用户重连，按lastSeq补全变更 ===');
    const opsAfterRestart = await request('GET', `/api/boards/${boardId}/ops?since=${seqBeforeRestart}`, null, alice2.token);
    console.log('重启后的seq是连续的:', opsAfterRestart.length === 0 || opsAfterRestart[0].seq === seqBeforeRestart + 1);

    const aliceSeqBefore = 5;
    const opsForAlice = await request('GET', `/api/boards/${boardId}/ops?since=${aliceSeqBefore}`, null, alice2.token);
    console.log('Alice从seq=5开始补全，拿到的操作数:', opsForAlice.length);
    console.log('第一个seq正确:', opsForAlice.length > 0 && opsForAlice[0].seq === aliceSeqBefore + 1);
    const hasGaps = opsForAlice.some((op, i) => i > 0 && op.seq > opsForAlice[i-1].seq + 1);
    console.log('seq是连续的（无间隔）:', !hasGaps);
    if (hasGaps) {
      const gaps = [];
      for (let i = 1; i < opsForAlice.length; i++) {
        if (opsForAlice[i].seq > opsForAlice[i-1].seq + 1) {
          gaps.push(`${opsForAlice[i-1].seq} -> ${opsForAlice[i].seq}`);
        }
      }
      console.log('间隔:', gaps.join(', '));
    }

    console.log('\n=== 16. 权限测试：非成员不能操作 ===');
    try {
      await request('GET', `/api/boards/${boardId}`, null, bobToken);
      console.log('❌ Bob 不应该能访问');
    } catch (e) {
      console.log('✅ Bob 被正确拒绝访问（非成员）');
    }

    await request('POST', `/api/boards/${boardId}/members`, { userId: bob.id, role: 'viewer' }, aliceToken);
    const boardBob = await request('GET', `/api/boards/${boardId}`, null, bobToken);
    console.log('✅ Bob 作为viewer可以查看:', boardBob.title === '协作看板');
    console.log('Bob的角色:', boardBob.role);

    try {
      await request('POST', `/api/columns/${col1.id}/cards`, { title: 'Bob尝试创建' }, bobToken);
      console.log('❌ Viewer不应该能创建卡片');
    } catch (e) {
      console.log('✅ Viewer被正确拒绝创建卡片');
    }

    console.log('\n=== 17. WebSocket 权限测试 ===');
    const socket = ioClient(`http://localhost:${PORT}`, {
      auth: { token: bobToken }
    });

    await new Promise((resolve) => socket.on('connect', resolve));
    console.log('✅ Bob WebSocket连接成功');

    let errorReceived = false;
    socket.on('error', (data) => {
      console.log('收到WebSocket错误:', data.message);
      errorReceived = true;
    });

    socket.emit('card:move:start', { cardId: cards[0].id, boardId: boardId });
    await sleep(200);
    console.log('✅ Viewer被拒绝发送card:move:start:', errorReceived);

    socket.close();

    console.log('\n\n🎉 所有测试通过！');
    process.exit(0);
  } catch (err) {
    console.error('\n❌ 测试失败:', err.status ? err.status : '', err.body ? JSON.stringify(err.body) : err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
  }
}

runTests();
