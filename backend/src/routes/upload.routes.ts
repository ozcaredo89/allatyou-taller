import { Router, NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { uploadFileToR2 } from '../services/s3Service';
import { requireAuth } from '../middlewares/auth.middleware';
import { MAX_OCR_IMAGE_BYTES, validOcrImage } from '../services/ocr.adapter';

const router = Router();

router.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage() });
const purchaseUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_OCR_IMAGE_BYTES, files: 1, fields: 0 } });

function singleReceipt(req: Request, res: Response, next: NextFunction) {
  if (req.user?.rol !== 'compras') { upload.single('archivo')(req, res, next); return; }
  purchaseUpload.single('archivo')(req, res, error => {
    if (error) { res.sendStatus(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400); return; }
    if (!req.file || !validOcrImage(req.file)) { res.sendStatus(415); return; }
    next();
  });
}

router.post('/', singleReceipt, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No se envió ningún archivo.' });
      return;
    }

    const fileUrl = await uploadFileToR2(req.file.buffer, req.file.originalname, req.file.mimetype);
    res.json({ url: fileUrl });
  } catch (error: any) {
    res.status(500).json({ error: 'Fallo subiendo archivo', details: error.message });
  }
});

router.post('/multiple', upload.array('archivos', 10), async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.files || !Array.isArray(req.files) || req.files.length === 0) {
      res.status(400).json({ error: 'No se enviaron archivos.' });
      return;
    }

    const uploadPromises = req.files.map((file) => 
      uploadFileToR2(file.buffer, file.originalname, file.mimetype)
    );
    
    const urls = await Promise.all(uploadPromises);
    res.json({ urls });
  } catch (error: any) {
    res.status(500).json({ error: 'Fallo subiendo archivos', details: error.message });
  }
});

export default router;
