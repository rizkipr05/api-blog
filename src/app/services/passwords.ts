import bcrypt from 'bcrypt';

const SALT_ROUNDS = 10;

const hash = async (password: string): Promise<string> => {
    return bcrypt.hash(password, SALT_ROUNDS);
}

const compare = async (password: string, comp: string): Promise<boolean> => {
    return bcrypt.compare(password, comp);
}

export {hash, compare}
