const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.resolve(__dirname, '../../uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },

  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/\s+/g, '-').replace(/[^\w.\-]/g, '');

    cb(null, `${Date.now()}-${safeName}`);
  },
});

module.exports = multer({ storage });

// Arquivos recebidos por Postar são do envio e não criam itens na Biblioteca.
module.exports.temporario = multer({ storage: multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const sufixo = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '';
    cb(null, require('../services/arquivosDoEnvio').nomeTemporario(req.user.id, sufixo));
  },
}) });
