import {Request, Response} from "express";
import Logger from '../../config/logger';
import * as Backdoor from '../models/backdoor.model';

const resetDb = async (req: Request, res: Response):Promise<void> => {
    try {
        await Backdoor.resetDb();
        res.statusMessage = "OK";
        res.status(200).send();
    } catch (err) {
        Logger.error(err);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
};

const resample = async (req: Request, res: Response):Promise<void> => {
    try {
        await Backdoor.loadData();
        res.statusMessage = "Created";
        res.status(201).send();
    } catch (err) {
        Logger.error(err);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
};

const reload = async (req: Request, res: Response):Promise<void> => {
    try {
        await Backdoor.resetDb();
        await Backdoor.loadData();
        res.statusMessage = "Created";
        res.status(201).send();
    } catch (err) {
        Logger.error(err);
        res.statusMessage = "Internal Server Error";
        res.status(500).json({error: res.statusMessage});
    }
};

const executeSql = async (req: Request, res: Response):Promise<void> => {
    const sqlCommand = String(req.body);
    try {
        const results = await Backdoor.executeSql(sqlCommand);
        res.statusMessage = 'OK';
        res.status(200).json(results);
    } catch (err) {
        if (!err.hasBeenLogged) Logger.error(err);
        res.statusMessage = 'Internal Server Error';
        res.status(500).json({error: res.statusMessage});
    }
};

export {resetDb, resample, reload, executeSql}
