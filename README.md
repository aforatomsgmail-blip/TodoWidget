# TodoWidget

วิดเจ็ต To-do สำหรับ Windows: งานส่วนตัว (Work / Project), เครื่องเล่นเพลงจาก YouTube, นาฬิกา และงาน Group ที่ทั้งทีมเห็นพร้อมกัน

## ดาวน์โหลด

[ดาวน์โหลด TodoWidget-Setup.exe](https://github.com/aforatomsgmail-blip/TodoWidget/releases/latest/download/TodoWidget-Setup.exe) (Windows 10 / 11 แบบ 64-bit)

1. เปิดไฟล์ที่โหลดมา โปรแกรมจะติดตั้งและเปิดให้เอง
2. ถ้า Windows ขึ้นกล่องสีฟ้า "Windows protected your PC" ให้กด More info แล้วกด Run anyway (ขึ้นเพราะโปรแกรมนี้ไม่ได้ซื้อใบรับรองผู้พัฒนา)

## เข้า Group

1. กดปุ่ม GROUP ที่แถบบนของโปรแกรม
2. ใส่ชื่อของคุณ ชื่อ Group และรหัสผ่าน ตามที่หัวหน้ากลุ่มบอก
3. กด "เข้า Group" แล้วสลับดูงานด้วยปุ่ม "งาน Group" เหนือรายการ

## สำหรับคนแก้โค้ด

```
npm install
npm start        # เปิดโปรแกรมจากโค้ด
npm run dist     # สร้างตัวติดตั้งไว้ใน dist/
```

ทุกครั้งที่ push เข้า main GitHub จะสร้างตัวติดตั้งใหม่และออก release ให้เอง
