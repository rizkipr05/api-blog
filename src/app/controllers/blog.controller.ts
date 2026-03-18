import {RequestHandler} from "express";
import Logger from "../../config/logger";
import {getPool} from "../../config/db";
import {RowDataPacket, ResultSetHeader} from "mysql2";
import {validate} from "../services/validator";
import schemas from "../resources/schemas.json";
import {getUserIdFromToken} from "../services/auth";

const parseId = (value: string | string[] | undefined): number | null => {
    if (value === undefined) return null;
    const raw = Array.isArray(value) ? value[0] : value;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0) return null;
    return parsed;
};

const parseIds = (value: string | string[] | undefined): number[] | null => {
    if (value === undefined) return [];
    const values = Array.isArray(value) ? value : value.split(',');
    const parsed: number[] = [];
    for (const raw of values) {
        const trimmed = raw.trim();
        if (trimmed.length === 0) continue;
        const num = Number.parseInt(trimmed, 10);
        if (Number.isNaN(num) || num < 0) return null;
        parsed.push(num);
    }
    return Array.from(new Set(parsed));
};

const formatDate = (value: Date | string): string => {
    return new Date(value).toISOString();
};

const ensureCategoriesExist = async (categoryIds: number[]): Promise<boolean> => {
    if (categoryIds.length === 0) return true;
    const placeholders = categoryIds.map(() => '?').join(',');
    const [rows] = await getPool().query<RowDataPacket[]>(
        `SELECT id FROM category WHERE id IN (${placeholders})`,
        categoryIds
    );
    return rows.length === categoryIds.length;
};

const ensureCitiesExist = async (cityIds: number[]): Promise<boolean> => {
    if (cityIds.length === 0) return true;
    const placeholders = cityIds.map(() => '?').join(',');
    const [rows] = await getPool().query<RowDataPacket[]>(
        `SELECT id FROM city WHERE id IN (${placeholders})`,
        cityIds
    );
    return rows.length === cityIds.length;
};

const hasSeriesConflict = async (series: string, userId: number): Promise<boolean> => {
    const [rows] = await getPool().query<RowDataPacket[]>(
        'SELECT creator_id FROM blog WHERE series IS NOT NULL AND LOWER(series) = LOWER(?) AND creator_id <> ? LIMIT 1',
        [series, userId]
    );
    return rows.length > 0;
};

export const getAllBlogs: RequestHandler = async (req, res) => {
    try {
        const validation = await validate(schemas.blog_search, req.query);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const startIndex = req.query.startIndex ? Number.parseInt(req.query.startIndex as string, 10) : 0;
        const count = req.query.count ? Number.parseInt(req.query.count as string, 10) : null;
        const q = req.query.q ? String(req.query.q) : null;
        const sortBy = req.query.sortBy ? String(req.query.sortBy) : null;
        const numReactions = req.query.numReactions ? Number.parseInt(req.query.numReactions as string, 10) : null;
        const creatorId = req.query.creatorId ? Number.parseInt(req.query.creatorId as string, 10) : null;

        if (startIndex < 0 || (count !== null && count < 0) || (numReactions !== null && numReactions < 0) || (creatorId !== null && creatorId < 0)) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const categoryIds = parseIds(req.query.categoryIds as string | string[] | undefined);
        const cityIds = parseIds(req.query.cityIds as string | string[] | undefined);
        if (categoryIds === null || cityIds === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        if (!(await ensureCategoriesExist(categoryIds))) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }
        if (!(await ensureCitiesExist(cityIds))) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const interactedRaw = req.query.interactedByMe ? String(req.query.interactedByMe) : null;
        const interactedByMe = interactedRaw === 'true';
        let interactedUserId: number | null = null;
        if (interactedByMe) {
            const token = req.header('X-Authorization');
            if (!token) {
                res.statusMessage = "Unauthorized";
                res.status(401).json({error: res.statusMessage});
                return;
            }
            interactedUserId = await getUserIdFromToken(token);
            if (interactedUserId === null) {
                res.statusMessage = "Unauthorized";
                res.status(401).json({error: res.statusMessage});
                return;
            }
        }

        const where: string[] = [];
        const params: Array<string | number> = [];
        const reactionCountSql = '(SELECT COUNT(*) FROM blog_reactions br WHERE br.blog_id = blog.id)';

        if (q) {
            where.push('(blog.title LIKE ? OR blog.description LIKE ?)');
            const like = `%${q}%`;
            params.push(like, like);
        }
        if (categoryIds.length > 0) {
            const placeholders = categoryIds.map(() => '?').join(',');
            where.push(`EXISTS (SELECT 1 FROM blog_categories bc2 WHERE bc2.blog_id = blog.id AND bc2.category_id IN (${placeholders}))`);
            params.push(...categoryIds);
        }
        if (cityIds.length > 0) {
            const placeholders = cityIds.map(() => '?').join(',');
            where.push(`blog.city_id IN (${placeholders})`);
            params.push(...cityIds);
        }
        if (numReactions !== null && !Number.isNaN(numReactions)) {
            where.push(`${reactionCountSql} >= ?`);
            params.push(numReactions);
        }
        if (creatorId !== null && !Number.isNaN(creatorId)) {
            where.push('blog.creator_id = ?');
            params.push(creatorId);
        }
        if (interactedByMe && interactedUserId !== null) {
            where.push('(EXISTS (SELECT 1 FROM blog_reactions br2 WHERE br2.blog_id = blog.id AND br2.user_id = ?) OR EXISTS (SELECT 1 FROM blog_comments bc3 WHERE bc3.blog_id = blog.id AND bc3.user_id = ?))');
            params.push(interactedUserId, interactedUserId);
        }

        const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

        const orderBy = (() => {
            switch (sortBy) {
                case 'ALPHABETICAL_ASC':
                    return 'blog.title ASC, blog.id ASC';
                case 'ALPHABETICAL_DESC':
                    return 'blog.title DESC, blog.id ASC';
                case 'REACTIONS_ASC':
                    return 'numReactions ASC, blog.id ASC';
                case 'REACTIONS_DESC':
                    return 'numReactions DESC, blog.id ASC';
                case 'CREATED_ASC':
                    return 'blog.creation_date ASC, blog.id ASC';
                case 'CREATED_DESC':
                default:
                    return 'blog.creation_date DESC, blog.id ASC';
            }
        })();

        const [countRows] = await getPool().query<RowDataPacket[]>(
            `SELECT COUNT(DISTINCT blog.id) as count FROM blog ${whereSql}`,
            params
        );
        const totalCount = countRows.length > 0 ? Number(countRows[0].count) : 0;

        const limitParts: string[] = [];
        const listParams = [...params];
        if (count !== null && !Number.isNaN(count)) {
            limitParts.push('LIMIT ?');
            listParams.push(count);
            limitParts.push('OFFSET ?');
            listParams.push(startIndex);
        } else if (startIndex && startIndex > 0) {
            limitParts.push('LIMIT 18446744073709551615 OFFSET ?');
            listParams.push(startIndex);
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            `SELECT blog.id as blogId,\n` +
            `blog.title,\n` +
            `blog.city_id as cityId,\n` +
            `blog.creator_id as creatorId,\n` +
            `u.first_name as creatorFirstName,\n` +
            `u.last_name as creatorLastName,\n` +
            `blog.series,\n` +
            `blog.creation_date as creationDate,\n` +
            `${reactionCountSql} as numReactions,\n` +
            `GROUP_CONCAT(DISTINCT bc.category_id ORDER BY bc.category_id) as categoryIds\n` +
            `FROM blog\n` +
            `JOIN user u ON u.id = blog.creator_id\n` +
            `JOIN blog_categories bc ON bc.blog_id = blog.id\n` +
            `${whereSql}\n` +
            `GROUP BY blog.id\n` +
            `ORDER BY ${orderBy}\n` +
            `${limitParts.join(' ')}`,
            listParams
        );

        const blogs = rows.map((row) => ({
            blogId: row.blogId,
            title: row.title,
            cityId: row.cityId,
            creatorId: row.creatorId,
            creatorFirstName: row.creatorFirstName,
            creatorLastName: row.creatorLastName,
            numReactions: row.numReactions,
            categoryIds: String(row.categoryIds).split(',').map((id) => Number.parseInt(id, 10)),
            series: row.series,
            creationDate: formatDate(row.creationDate)
        }));

        res.statusMessage = "OK";
        res.status(200).json({blogs, count: totalCount});
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const getBlog: RequestHandler = async (req, res) => {
    try {
        const blogId = parseId(req.params.id);
        if (blogId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const reactionCountSql = '(SELECT COUNT(*) FROM blog_reactions br WHERE br.blog_id = blog.id)';
        const [rows] = await getPool().query<RowDataPacket[]>(
            `SELECT blog.id as blogId,\n` +
            `blog.title,\n` +
            `blog.description,\n` +
            `blog.city_id as cityId,\n` +
            `blog.creator_id as creatorId,\n` +
            `u.first_name as creatorFirstName,\n` +
            `u.last_name as creatorLastName,\n` +
            `blog.series,\n` +
            `blog.creation_date as creationDate,\n` +
            `${reactionCountSql} as numReactions,\n` +
            `(SELECT COUNT(DISTINCT bc2.user_id) FROM blog_comments bc2 WHERE bc2.blog_id = blog.id) as numberOfUniqueCommenters,\n` +
            `GROUP_CONCAT(DISTINCT bc.category_id ORDER BY bc.category_id) as categoryIds\n` +
            `FROM blog\n` +
            `JOIN user u ON u.id = blog.creator_id\n` +
            `JOIN blog_categories bc ON bc.blog_id = blog.id\n` +
            `WHERE blog.id = ?\n` +
            `GROUP BY blog.id`,
            [blogId]
        );

        if (rows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const row = rows[0];
        res.statusMessage = "OK";
        res.status(200).json({
            blogId: row.blogId,
            title: row.title,
            description: row.description,
            cityId: row.cityId,
            creatorId: row.creatorId,
            creatorFirstName: row.creatorFirstName,
            creatorLastName: row.creatorLastName,
            numReactions: row.numReactions,
            numberOfUniqueCommenters: row.numberOfUniqueCommenters,
            categoryIds: String(row.categoryIds).split(',').map((id) => Number.parseInt(id, 10)),
            series: row.series,
            creationDate: formatDate(row.creationDate)
        });
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const addBlog: RequestHandler = async (req, res) => {
    try {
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

        const validation = await validate(schemas.blog_post, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const {title, description, cityId, categoryIds, series} = req.body;

        if (!(await ensureCitiesExist([cityId]))) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }
        if (!(await ensureCategoriesExist(categoryIds))) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        if (series && await hasSeriesConflict(series, userId)) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        const [result] = await getPool().query<ResultSetHeader>(
            'INSERT INTO blog (title, description, creation_date, series, creator_id, city_id) VALUES (?, ?, NOW(), ?, ?, ?)',
            [title, description, series ?? null, userId, cityId]
        );

        const blogId = result.insertId;
        const values = categoryIds.map((categoryId: number) => [blogId, categoryId]);
        await getPool().query(
            'INSERT INTO blog_categories (blog_id, category_id) VALUES ?',
            [values]
        );

        res.statusMessage = "Created";
        res.status(201).json({blogId});
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const updateBlog: RequestHandler = async (req, res) => {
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

        const validation = await validate(schemas.blog_patch, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const [existingRows] = await getPool().query<RowDataPacket[]>(
            'SELECT creator_id, series FROM blog WHERE id = ?',
            [blogId]
        );
        if (existingRows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }
        const existing = existingRows[0];
        if (existing.creator_id !== userId) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        const {title, description, cityId, categoryIds, series} = req.body;
        if (!title && !description && !cityId && !categoryIds && !series) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        if (series && existing.series) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }
        if (series && await hasSeriesConflict(series, userId)) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        if (cityId !== undefined && !(await ensureCitiesExist([cityId]))) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }
        if (categoryIds !== undefined && !(await ensureCategoriesExist(categoryIds))) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const fields: string[] = [];
        const params: Array<string | number | null> = [];
        if (title) {
            fields.push('title = ?');
            params.push(title);
        }
        if (description) {
            fields.push('description = ?');
            params.push(description);
        }
        if (cityId !== undefined) {
            fields.push('city_id = ?');
            params.push(cityId);
        }
        if (series !== undefined) {
            fields.push('series = ?');
            params.push(series);
        }

        if (fields.length > 0) {
            params.push(blogId);
            await getPool().query(
                `UPDATE blog SET ${fields.join(', ')} WHERE id = ?`,
                params
            );
        }

        if (categoryIds !== undefined) {
            await getPool().query('DELETE FROM blog_categories WHERE blog_id = ?', [blogId]);
            const values = categoryIds.map((categoryId: number) => [blogId, categoryId]);
            await getPool().query(
                'INSERT INTO blog_categories (blog_id, category_id) VALUES ?',
                [values]
            );
        }

        res.statusMessage = "OK";
        res.status(200).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const deleteBlog: RequestHandler = async (req, res) => {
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

        const [blogRows] = await getPool().query<RowDataPacket[]>(
            'SELECT creator_id FROM blog WHERE id = ?',
            [blogId]
        );
        if (blogRows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }
        if (blogRows[0].creator_id !== userId) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        const [commentRows] = await getPool().query<RowDataPacket[]>(
            'SELECT id FROM blog_comments WHERE blog_id = ? LIMIT 1',
            [blogId]
        );
        if (commentRows.length > 0) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        await getPool().query('DELETE FROM blog WHERE id = ?', [blogId]);
        res.statusMessage = "OK";
        res.status(200).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const getCategories: RequestHandler = async(req, res): Promise<void> => {
    try {
        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT id as categoryId, name FROM category ORDER BY id ASC'
        );
        res.statusMessage = "OK";
        res.status(200).json(rows);
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const getCities: RequestHandler = async(req, res): Promise<void> => {
    try {
        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT id as cityId, name FROM city ORDER BY id ASC'
        );
        res.statusMessage = "OK";
        res.status(200).json(rows);
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export const getSeries: RequestHandler = async (req, res): Promise<void> => {
    try {
        const userId = parseId(req.params.id);
        if (userId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const [userRows] = await getPool().query<RowDataPacket[]>(
            'SELECT id FROM user WHERE id = ?',
            [userId]
        );
        if (userRows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT DISTINCT series FROM blog WHERE creator_id = ? AND series IS NOT NULL ORDER BY series ASC',
            [userId]
        );
        const series = rows.map((row) => row.series);
        res.statusMessage = "OK";
        res.status(200).json(series);
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}
