// The short guide shown inside the program (big screen → วิธีใช้ / How to use), in Thai and in English.
// One card per subject, a few plain lines each: what to press, in the words on the buttons.
window.TW_GUIDE = {
  th: [
    ['เริ่มต้น', ['ลากแถบดำด้านบนเพื่อย้ายวิดเจ็ต', 'ปุ่มบนแถบ: ค้นหา ตั้งค่า อยู่บนสุด จอใหญ่ Locked In ย่อ และปิด', 'ปุ่มย่อ (ลูกศรหนีบ): เลือกเหลือแค่เพลง หรือเหลือแค่งาน', 'ปิดแล้วเปิดใหม่ได้จากไอคอนบนหน้าจอ งานและเพลงอยู่ครบ']],
    ['งานส่วนตัว', ['กด + Work ใหม่ แล้วกด + โปรเจกต์ใหม่', 'พิมพ์งานในช่อง + เพิ่มงาน แล้วกด Enter', 'งานเสร็จ กดกล่องหน้างาน · คลิกข้อความเพื่อแก้', 'จุดสามจุดท้ายงาน: วันกำหนด ความสำคัญ งานย่อย']],
    ['เพลง', ['พิมพ์ชื่อเพลงในช่องใต้เครื่องเล่น แล้วกด Enter', 'กด Play เพื่อฟังเลย หรือ + Playlist เพื่อเก็บ', 'ปิดโปรแกรมแล้วเปิดใหม่ กดเล่นจะต่อจากวินาทีเดิม', 'คลิปยาว 10 นาทีขึ้นไป จำจุดที่ฟังค้างไว้เอง']],
    ['Locked In', ['กดปุ่มแม่กุญแจ แล้วเลือก เพลง หรือ งาน วิดเจ็ตเหลือแถบเล็กที่มุมขวาล่าง', 'ปุ่มรูปกล้องบนแถบ: ซ่อนหรือแสดงวิดีโอของเพลง', 'ลากแถบไปวางตรงไหนก็ได้ เปิดครั้งหน้ากลับมาที่มุมขวาล่าง', 'ปุ่มลูกศรสองทาง: กลับเป็นวิดเจ็ตเต็ม']],
    ['จอใหญ่', ['ผังงาน: ลากงานไปวางที่การ์ดอื่น ดับเบิลคลิกเพื่อแก้ชื่อ', 'แผนที่สาย: คลิกสถานีเพื่อติ๊กงาน รถจะวิ่งไปสถานีถัดไป', 'Notepad: กด + Work, + Project, + Note เพื่อเพิ่มบรรทัด หรือพิมพ์เอง แล้วกด Ctrl+S เพื่อบันทึกเป็นงาน', 'ปุ่ม งานส่วนตัว / งาน Group ด้านบน: เลือกว่าจะดูงานชุดไหน', 'Ctrl+Z เลิกทำ · ล้อเมาส์ซูม · ลากพื้นหลังเพื่อเลื่อน']],
    ['งาน Group', ['กด GROUP ใส่ชื่อของคุณ ชื่อ Group และรหัสผ่าน', 'หัวหน้า: กดปุ่ม งาน Group พิมพ์สั่งงาน เลือกคนรับ แนบไฟล์ได้', 'สมาชิก: เปิดงาน แล้วกด ส่งงาน ติ๊กได้ครั้งเดียว', 'กดส่งผิด หัวหน้ากดกล่องติ๊กของงานนั้นเพื่อติ๊กออกให้']],
    ['ตั้งค่า', ['รูปมาสคอต: ใส่รูป PNG หรือ GIF ของตัวเองได้', 'ธีมสี ขนาดวิดเจ็ต และภาษา ไทย / English', 'โหมด Low RAM: สำหรับเครื่องแรมน้อย', 'อัปเดตมาเอง ขึ้นข้อความเมื่อไหร่ กด รีสตาร์ต']],
    ['คีย์ลัด', ['Space: เล่นหรือหยุดเพลง', 'Ctrl+F: ค้นหางาน', 'คลิกขวาที่เพลงหรือแท็บ: ดูคำสั่งทั้งหมด', 'ล้อเมาส์บนเครื่องเล่น: ปรับเสียง']]
  ],
  en: [
    ['Getting started', ['Drag the black bar at the top to move the widget', 'Buttons on the bar: search, settings, always on top, big screen, Locked In, shrink and close', 'The shrink button (two arrows pinching): keep music only, or tasks only', 'Close it and open it again from the desktop icon. Your tasks and music stay']],
    ['My tasks', ['Press + New Work, then + New project', 'Type a task in the + Add a task box and press Enter', 'Finished? Press the box in front of the task · click the words to edit', 'The three dots on a task: due date, priority, sub-tasks']],
    ['Music', ['Type a song name in the box under the player and press Enter', 'Press Play to listen now, or + Playlist to keep it', 'Close the program and open it again: play continues from the same second', 'Clips of 10 minutes or more remember where you stopped']],
    ['Locked In', ['Press the padlock and pick Music or Tasks. The widget becomes a small strip at the bottom-right', 'The camera button on the strip hides or shows the song video', 'Drag the strip anywhere. Next time it opens at the bottom-right again', 'The two-arrow button brings the full widget back']],
    ['Big screen', ['Board: drag a task onto another card, double-click to rename', 'Route map: click a stop to tick the task and the train moves on', 'Notepad: press + Work, + Project, + Note to add a line, or type it yourself, then press Ctrl+S to save it as tasks', 'The My tasks / Group work buttons at the top pick which list you see', 'Ctrl+Z undo · wheel to zoom · drag the background to move']],
    ['Group work', ['Press GROUP and enter your name, the Group name and the password', 'Head: press Group work, type an assignment, pick who gets it, attach files', 'Member: open the task, then press Send work. One tick only', 'Sent by mistake? The Head presses that task\'s tick box to undo it']],
    ['Settings', ['Mascot picture: use your own PNG or GIF', 'Color theme, widget size and language (ไทย / English)', 'Low RAM mode: for computers with little memory', 'Updates arrive by themselves. Press Restart when the message shows']],
    ['Shortcuts', ['Space: play or stop the music', 'Ctrl+F: search tasks', 'Right-click a song or a tab: all commands', 'Mouse wheel on the player: volume']]
  ]
};
