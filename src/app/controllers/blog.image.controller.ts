import Logger from "../../config/logger";
import {RequestHandler} from "express";
import {getPool} from "../../config/db";
import {RowDataPacket} from "mysql2";
import {getUserIdFromToken} from "../services/auth";
import fs from "mz/fs";
import path from "path";
import {getExtensionFromMime, getMimeFromFilename} from "../services/images";

const imageDirectory = './storage/images/';

const parseId = (value: string | string[] | undefined): number | null => {
    if (value === undefined) return null;
    const raw = Array.isArray(value) ? value[0] : value;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0) return null;
    return parsed;
};

export const getBlogImage: RequestHandler = async (req, res): Promise<void> => {
    try {
        const blogId = parseId(req.params.id);
        if (blogId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT image_filename FROM blog WHERE id = ?',
            [blogId]
        );
        if (rows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const filename = rows[0].image_filename as string | null;
        if (!filename) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const filePath = path.join(imageDirectory, filename);
        if (!(await fs.exists(filePath))) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const mime = getMimeFromFilename(filename);
        if (!mime) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }
        const data = await fs.readFile(filePath);
        res.statusMessage = "OK";
        res.status(200).contentType(mime).send(data);
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const setBlogImage: RequestHandler = async (req, res): Promise<void> => {
    try {
        const blogId = parseId(req.params.id);
        if (blogId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const token = req.header('X-Authorization');
        if (!token) {
            res.statusMessage = "Unauthorized";
            res.status(401).json({error: res.statusMessage});
            return;
        }
        const userId = await getUserIdFromToken(token);
        if (userId === null) {
            res.statusMessage = "Unauthorized";
            res.status(401).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT creator_id, image_filename FROM blog WHERE id = ?',
            [blogId]
        );
        if (rows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }
        if (rows[0].creator_id !== userId) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        const extension = getExtensionFromMime(req.header('content-type'));
        if (!extension || !Buffer.isBuffer(req.body) || req.body.length === 0) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const filename = `blog_${blogId}.${extension}`;
        const filePath = path.join(imageDirectory, filename);

        const previousFilename = rows[0].image_filename as string | null;
        const existed = Boolean(previousFilename);
        if (previousFilename && previousFilename !== filename) {
            const previousPath = path.join(imageDirectory, previousFilename);
            if (await fs.exists(previousPath)) {
                await fs.unlink(previousPath);
            }
        }

        await fs.writeFile(filePath, req.body);
        await getPool().query(
            'UPDATE blog SET image_filename = ? WHERE id = ?',
            [filename, blogId]
        );

        res.statusMessage = existed ? "OK" : "Created";
        res.status(existed ? 200 : 201).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}
