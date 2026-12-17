const { WebSocketServer } = require("ws");
const cookie = require("cookie");
const signature = require("cookie-signature");
const { store: sessionStore } = require("./config/session");
const pool = require("./config/database");
const wss = new WebSocketServer({ noServer: true });
const clients = new Map();
function reject(socket,code,message){socket.write(`HTTP/1.1 ${code} ${message}\r\nConnection: close\r\n\r\n`);socket.destroy();}
function attachOrderSocket(server){
 server.on("upgrade",(req,socket,head)=>{
  const origin=`${req.headers["x-forwarded-proto"]||"http"}://${req.headers.host}`;
  let path;try{path=new URL(req.url,origin).pathname;}catch{return reject(socket,400,"Bad Request");}
  if(path!=="/ws/orders"||req.headers.origin!==origin)return reject(socket,403,"Forbidden");
  if(!process.env.SESSION_SECRET)return reject(socket,500,"Server Error");
  let sid;try{const raw=cookie.parse(req.headers.cookie||{})["estore.sid"];if(!raw||!raw.startsWith("s:"))return reject(socket,401,"Unauthorized");sid=signature.unsign(raw.slice(2),process.env.SESSION_SECRET);}catch{return reject(socket,401,"Unauthorized");}
  if(!sid)return reject(socket,401,"Unauthorized");
  sessionStore.get(sid,(error,sess)=>{
   const user=sess?.user;const id=Number(user?.user_id??user?.id??user?.customer_id);
   const expires=sess?.cookie?.expires?Date.parse(sess.cookie.expires):0;
   if(error||!sess||!user||user.role!=="CUSTOMER"||!Number.isSafeInteger(id)||id<=0||(expires&&expires<=Date.now()))return reject(socket,401,"Unauthorized");
   wss.handleUpgrade(req,socket,head,ws=>{ws.customerId=id;wss.emit("connection",ws);});
  });
 });
}
wss.on("connection",async ws=>{
 const id=ws.customerId;if(!clients.has(id))clients.set(id,new Set());clients.get(id).add(ws);
 try{const [orders]=await pool.execute("SELECT order_id,order_status FROM ORDERS WHERE customer_id=? ORDER BY order_id DESC",[id]);if(ws.readyState===1)ws.send(JSON.stringify({type:"orders",orders}));}catch{ws.close(1011,"Unable to load orders");}
 ws.on("close",()=>{const set=clients.get(id);if(set){set.delete(ws);if(!set.size)clients.delete(id);}});
});
function notifyOrderStatus(customerId,orderId,status){for(const ws of clients.get(Number(customerId))||[])if(ws.readyState===1)ws.send(JSON.stringify({type:"order_status",order_id:Number(orderId),order_status:status}));}
module.exports={attachOrderSocket,notifyOrderStatus};
