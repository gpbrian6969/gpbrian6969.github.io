# 5.891 賽車

手機打開就能玩的 3D 賽車：**https://gpbrian6969.github.io/race/**

十二條賽道：銀石、蒙札、斯帕、紅牛環、鈴鹿、贊德福特、摩納哥、奧斯汀、英特拉哥斯、蒙特婁，還有夜間比賽的巴林和新加坡。支援觸控和 Xbox 手把。

輪胎有軟胎、中性胎、硬胎、半雨胎、全雨胎五種，會磨損、會升溫，可以進站換。天氣可以選晴天、陰天、下雨，或是比賽中途變天。開錯了可以倒帶，每個彎會打分數，比賽賺的點數可以在車庫升級和調校賽車，暫停時可以拍照。

可以玩的模式：正賽、錦標賽（一整季累積積分）、計時賽（和自己或 2025 年桿位圈的幽靈車比）、一對一、追逐賽、團隊賽、淘汰賽、超車挑戰、限時闖關、彎道特訓，以及最多 8 人的連線對戰。

## 找朋友一起玩

模式選「連線」，按「邀請朋友」把連結傳出去，朋友點開就會進到同一個房間。也可以直接輸入對方的四位數房號。一個房間最多 8 人。

- 這個網站沒有自己的伺服器。手機先透過公開的 Nostr 轉接站找到彼此（內容加密），之後的資料由手機直接傳給手機（WebRTC）。
- 手機之間直接連線，代表同房間的人在技術上看得到彼此的 IP 位址，所以房號和連結只給認識的人。
- 有些公司、學校或行動網路會擋住這種直接連線，遇到時換一個網路再試。

## 存檔

進度會自動存在自己的裝置裡。想換裝置接著玩，到主選單的「存檔」開啟雲端存檔，會拿到一組 12 個字的存檔碼；在別台裝置輸入這組碼，或用相機掃 QR code，就能接著玩。同一台裝置也可以分成好幾個玩家。

- 不用註冊。進度先在裝置上用存檔碼加密（AES-GCM），再放到十個公開的 Nostr 轉接站（NIP-78）。轉接站看不到內容，也不知道是誰的，只看得到連線的 IP 位址。
- 拿到存檔碼的人就能讀和改那份進度，所以別傳給別人。
- 公開轉接站不保證永久保存，所以每台裝置裡一定還留著一份，連上時會自動把缺的補回去。也可以用「複製文字備份」自己留一份。
- 兩台裝置分開玩過也沒關係，下次連上會合併：點數和經驗相加，紀錄留比較好的。

## 檔案

| 位置 | 內容 |
| --- | --- |
| `race/` | 整個遊戲。沒有編譯步驟，瀏覽器直接執行這些檔案 |
| `race/js/` | 程式。`rtc.js` 是連線，`keep.js` 是雲端存檔，`place.js` 是房號、邀請和全螢幕 |
| `race/t/` | 每條賽道的資料 |
| `race/lib/` | three.js、Trystero，以及存檔用的簽章和 QR code |
| `LICENSES/` | 用到的外部資料與程式的授權全文 |

在自己的電腦上跑：在這個資料夾執行 `python3 -m http.server`，再打開 `http://localhost:8000/race/`。

## 資料來源與授權

| 用到的東西 | 來源 | 授權 |
| --- | --- | --- |
| 賽道中線與寬度 | [TUMFTM racetrack-database](https://github.com/TUMFTM/racetrack-database)，原始座標來自 © [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright) | LGPL-3.0，ODbL |
| 新加坡和摩納哥的賽道中線 | [f1-circuits](https://github.com/bacinger/f1-circuits) | MIT |
| 高低差與行車線的參考 | [TracingInsights 2025](https://github.com/TracingInsights/2025) | Apache-2.0 |
| 樹木 | 用 [ez-tree](https://github.com/dgreenheck/ez-tree) 產生 | MIT |
| 3D 繪圖 | [three.js](https://github.com/mrdoob/three.js) | MIT |
| 連線 | [Trystero](https://github.com/dmotz/trystero)，內含 [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1) | MIT |
| 雲端存檔 | [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1)、[lean-qr](https://github.com/davidje13/lean-qr) | MIT |
| 數字字體 | [Sofia Sans](https://github.com/lettersoup/Sofia-Sans)（只取用到的字） | OFL-1.1 |

`race/t/*/track.json` 是由 racetrack-database 的資料改成的（新加坡和摩納哥是由 f1-circuits 改成的）：重新取樣、對齊起終點線，並加上高低差、傾斜和行車線。由 racetrack-database 改成的那些檔案同樣以 LGPL-3.0 提供。

車隊、贊助商和車輛外觀都是虛構的。這個遊戲和任何賽事、車隊、賽道的經營者都沒有關係。
