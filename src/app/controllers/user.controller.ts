import {RequestHandler} from "express";
import Logger from '../../config/logger';
import {getPool} from "../../config/db";
import {RowDataPacket, ResultSetHeader} from "mysql2";
import {validate} from "../services/validator";
import schemas from "../resources/schemas.json";
import * as passwords from "../services/passwords";
import randtoken from "rand-token";
import {getUserIdFromToken} from "../services/auth";

const parseId = (value: string | string[] | undefined): number | null => {
    if (value === undefined) return null;
    const raw = Array.isArray(value) ? value[0] : value;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0) return null;
    return parsed;
};

const register: RequestHandler = async (req, res): Promise<void> => {
    try {
        const validation = await validate(schemas.user_register, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const {firstName, lastName, email, password} = req.body;
        const [existing] = await getPool().query<RowDataPacket[]>(
            'SELECT id FROM user WHERE email = ?',
            [email]
        );
        if (existing.length > 0) {
            res.statusMessage = "Email already in use";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const hashed = await passwords.hash(password);
        const [result] = await getPool().query<ResultSetHeader>(
            'INSERT INTO user (email, first_name, last_name, password) VALUES (?, ?, ?, ?)',
            [email, firstName, lastName, hashed]
        );

        res.statusMessage = "Created";
        res.status(201).json({userId: result.insertId});
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

const login: RequestHandler = async (req, res): Promise<void> => {
    try {
        const validation = await validate(schemas.user_login, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const {email, password} = req.body;
        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT id, password FROM user WHERE email = ?',
            [email]
        );
        if (rows.length === 0) {
            res.statusMessage = "Unauthorized";
            res.status(401).json({error: res.statusMessage});
            return;
        }

        const user = rows[0];
        const matches = await passwords.compare(password, user.password as string);
        if (!matches) {
            res.statusMessage = "Unauthorized";
            res.status(401).json({error: res.statusMessage});
            return;
        }

        const token = randtoken.generate(32);
        await getPool().query(
            'UPDATE user SET auth_token = ? WHERE id = ?',
            [token, user.id]
        );

        res.statusMessage = "OK";
        res.status(200).json({userId: user.id, token});
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

const logout: RequestHandler = async (req, res): Promise<void> => {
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

        await getPool().query(
            'UPDATE user SET auth_token = NULL WHERE id = ?',
            [userId]
        );
        res.statusMessage = "OK";
        res.status(200).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

const view: RequestHandler = async (req, res): Promise<void> => {
    try {
        const userId = parseId(req.params.id);
        if (userId === null) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const [rows] = await getPool().query<RowDataPacket[]>(
            'SELECT id, email, first_name, last_name FROM user WHERE id = ?',
            [userId]
        );
        if (rows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        const token = req.header('X-Authorization');
        const requesterId = token ? await getUserIdFromToken(token) : null;

        const user = rows[0];
        if (requesterId === userId) {
            res.statusMessage = "OK";
            res.status(200).json({
                firstName: user.first_name,
                lastName: user.last_name,
                email: user.email
            });
            return;
        }

        res.statusMessage = "OK";
        res.status(200).json({
            firstName: user.first_name,
            lastName: user.last_name
        });
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

const update: RequestHandler = async (req, res): Promise<void> => {
    try {
        const userId = parseId(req.params.id);
        if (userId === null) {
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
        const requesterId = await getUserIdFromToken(token);
        if (requesterId === null) {
            res.statusMessage = "Unauthorized";
            res.status(401).json({error: res.statusMessage});
            return;
        }
        if (requesterId !== userId) {
            res.statusMessage = "Forbidden";
            res.status(403).json({error: res.statusMessage});
            return;
        }

        const validation = await validate(schemas.user_edit, req.body);
        if (validation !== true) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const {firstName, lastName, email, password, currentPassword} = req.body;
        if (!firstName && !lastName && !email && !password && !currentPassword) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const [existingUserRows] = await getPool().query<RowDataPacket[]>(
            'SELECT password, email FROM user WHERE id = ?',
            [userId]
        );
        if (existingUserRows.length === 0) {
            res.statusMessage = "Not Found";
            res.status(404).json({error: res.statusMessage});
            return;
        }

        if ((password && !currentPassword) || (!password && currentPassword)) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        const fields: string[] = [];
        const params: Array<string | number> = [];

        if (email) {
            const [emailRows] = await getPool().query<RowDataPacket[]>(
                'SELECT id FROM user WHERE email = ? AND id <> ?',
                [email, userId]
            );
            if (emailRows.length > 0) {
                res.statusMessage = "Email already in use";
                res.status(400).json({error: res.statusMessage});
                return;
            }
            fields.push('email = ?');
            params.push(email);
        }

        if (firstName) {
            fields.push('first_name = ?');
            params.push(firstName);
        }
        if (lastName) {
            fields.push('last_name = ?');
            params.push(lastName);
        }

        if (password && currentPassword) {
            const currentHash = existingUserRows[0].password as string;
            const matches = await passwords.compare(currentPassword, currentHash);
            if (!matches) {
                res.statusMessage = "Unauthorized";
                res.status(401).json({error: res.statusMessage});
                return;
            }
            if (password === currentPassword) {
                res.statusMessage = "Forbidden";
                res.status(403).json({error: res.statusMessage});
                return;
            }
            const newHash = await passwords.hash(password);
            fields.push('password = ?');
            params.push(newHash);
        }

        if (fields.length === 0) {
            res.statusMessage = "Bad Request";
            res.status(400).json({error: res.statusMessage});
            return;
        }

        params.push(userId);
        await getPool().query(
            `UPDATE user SET ${fields.join(', ')} WHERE id = ?`,
            params
        );
        res.statusMessage = "OK";
        res.status(200).send();
    } catch (error) {
        Logger.error(error);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
}

export {register, login, logout, view, update}
