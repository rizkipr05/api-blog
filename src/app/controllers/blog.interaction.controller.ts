import Logger from "../../config/logger";
import {RequestHandler} from "express";
import {getPool} from "../../config/db";
import {RowDataPacket} from "mysql2";
import {getUserIdFromToken} from "../services/auth";
import {validate} from "../services/validator";
import schemas from "../resources/schemas.json";

const parseId = (value: string | string[] | undefined): number | null => {
    if (value === undefined) return null;
    const raw = Array.isArray(value) ? value[0] : value;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0) return null;
    return parsed;
};

const formatDate = (value: Date | string): string => {
    return new Date(value).toISOString();
};

const blogExists = async (blogId: number): Promise<boolean> => {
    const [rows] = await getPool().query<RowDataPacket[]>(
        'SELECT id FROM blog WHERE id = ?',
        [blogId]
    );
    return rows.length > 0;
};

export const getAllBlogReactions: RequestHandler = async (req, res) => {
    try {
        const blogId = parseId(req.params.id);
        if (blogId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }
        if (!(await blogExists(blogId))) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT user_id as userId, reaction FROM blog_reactions WHERE blog_id = ?',
            [blogId]
        );
        res.statusMessage = "OK";
        res.status(200).json(rows);
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const reactToBlog: RequestHandler = async (req, res) => {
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

        const validation = await validate(schemas.blog_react, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const [blogRows] = await getPool().query<RowDataPacket[]>(
            'SELECT creator_id FROM blog WHERE id = ?',
            [blogId]
        );
        if (blogRows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }
        if (blogRows[0].creator_id === userId) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        await getPool().query(
            'INSERT INTO blog_reactions (blog_id, user_id, reaction) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE reaction = VALUES(reaction)',
            [blogId, userId, req.body.reaction]
        );
        res.statusMessage = "OK";
        res.status(200).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const deleteReactionFromBlog: RequestHandler = async (req, res) => {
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

        if (!(await blogExists(blogId))) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT id FROM blog_reactions WHERE blog_id = ? AND user_id = ?',
            [blogId, userId]
        );
        if (rows.length === 0) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        await getPool().query(
            'DELETE FROM blog_reactions WHERE blog_id = ? AND user_id = ?',
            [blogId, userId]
        );
        res.statusMessage = "OK";
        res.status(200).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const getAllBlogComments: RequestHandler = async (req, res) => {
    try {
        const blogId = parseId(req.params.id);
        if (blogId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }
        if (!(await blogExists(blogId))) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            `SELECT c.id as commentId,\n` +
            `c.user_id as commenterId,\n` +
            `c.comment,\n` +
            `u.first_name as commenterFirstName,\n` +
            `u.last_name as commenterLastName,\n` +
            `c.timestamp,\n` +
            `c.parent_id as parentId\n` +
            `FROM blog_comments c\n` +
            `JOIN user u ON u.id = c.user_id\n` +
            `WHERE c.blog_id = ?\n` +
            `ORDER BY c.timestamp DESC`,
            [blogId]
        );

        const comments = rows.map((row) => ({
            commentId: row.commentId,
            commenterId: row.commenterId,
            comment: row.comment,
            commenterFirstName: row.commenterFirstName,
            commenterLastName: row.commenterLastName,
            timestamp: formatDate(row.timestamp),
            parentId: row.parentId
        }));

        res.statusMessage = "OK";
        res.status(200).json(comments);
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const addCommentToBlog: RequestHandler = async (req, res) => {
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

        const validation = await validate(schemas.blog_comment_post, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        if (!(await blogExists(blogId))) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const parentId = req.body.parentId ?? null;
        if (parentId !== null) {
            const [rows] = await getPool().query<RowDataPacket[]>(
                'SELECT id, parent_id, blog_id FROM blog_comments WHERE id = ?',
                [parentId]
            );
            if (rows.length === 0) {
                res.statusMessage = "Bad Request";
                res.status(400).json({error: res.statusMessage});
                return;
            }
            if (rows[0].blog_id !== blogId) {
                res.statusMessage = "Bad Request";
                res.status(400).json({error: res.statusMessage});
                return;
            }
            if (rows[0].parent_id !== null) {
                res.statusMessage = "Forbidden";
                res.status(403).json({error: res.statusMessage});
                return;
            }
        }

        await getPool().query(
            'INSERT INTO blog_comments (blog_id, user_id, parent_id, comment) VALUES (?, ?, ?, ?)',
            [blogId, userId, parentId, req.body.comment]
        );

        res.statusMessage = "Created";
        res.status(201).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}
