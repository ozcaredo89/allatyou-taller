import { Request, Response } from 'express';
import { supabase } from '../config/supabase';

export const getVehiculos = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabase
      .from('taller_vehiculos')
      .select('*, taller_clientes(*)')
      .eq('empresa_id', req.empresa_id);

    if (error) throw error;
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getVehiculoByPlaca = async (req: Request, res: Response): Promise<void> => {
  try {
    const { placa } = req.params;
    const { data, error } = await supabase
      .from('taller_vehiculos')
      .select('*, taller_clientes(*)')
      .eq('empresa_id', req.empresa_id)
      .eq('placa', String(placa).toUpperCase())
      .single();
    
    if (error && error.code !== 'PGRST116') throw error;
    if (!data) {
      res.status(200).json(null);
      return;
    }
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createVehiculo = async (req: Request, res: Response): Promise<void> => {
  try {
    const { cliente_id, placa, marca, linea, modelo_anio, color } = req.body;
    const { vin, placa_emirato, placa_codigo, placa_numero } = req.body;
    const normalizedVin = typeof vin === 'string' ? vin.trim().toUpperCase() : '';
    if (normalizedVin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(normalizedVin)) {
      res.status(400).json({ error: 'VIN inválido' });
      return;
    }
    const registration = Object.fromEntries(Object.entries({ placa_emirato, placa_codigo, placa_numero })
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([key, value]) => [key, (value as string).trim().slice(0, 160)]));
    if (normalizedVin || Object.keys(registration).length) {
      const { data: client, error } = await supabase.from('taller_clientes').select('id')
        .eq('empresa_id', req.empresa_id).eq('id', cliente_id).maybeSingle();
      if (error) throw error;
      if (!client) { res.sendStatus(404); return; }
    }
    
    const { data: existing } = await supabase
      .from('taller_vehiculos')
      .select('*')
      .eq('empresa_id', req.empresa_id)
      .eq('placa', String(placa).toUpperCase())
      .single();

    if (existing) {
       res.status(400).json({ error: 'Vehiculo con placa ya existe' });
       return;
    }

    const { data, error } = await supabase
      .from('taller_vehiculos')
      .insert([{ 
        cliente_id, 
        placa: String(placa).toUpperCase(), 
        marca, 
        linea, 
        modelo_anio, 
        color,
        ...registration,
        ...(normalizedVin ? { vin: normalizedVin } : {}),
        empresa_id: req.empresa_id
      }])
      .select()
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (error: any) {
    if (error.code === '23505') {
      res.status(400).json({ error: 'Este vehículo ya se encuentra registrado en tu taller.' });
      return;
    }
    res.status(500).json({ error: error.message });
  }
};

export const updateVehiculo = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { placa, marca, linea, modelo_anio, color, cliente_id } = req.body;
    const placaToSave = String(placa).toUpperCase();

    // Validar unicidad de placa (asegurar que no existe en OTRO id)
    const { data: existing } = await supabase
      .from('taller_vehiculos')
      .select('id')
      .eq('empresa_id', req.empresa_id)
      .eq('placa', placaToSave)
      .neq('id', id)
      .single();

    if (existing) {
       res.status(400).json({ error: 'Esta placa ya está registrada en otro vehículo.' });
       return;
    }

    const updatePayload: any = {
      placa: placaToSave,
      marca,
      linea,
      modelo_anio,
      color
    };

    if (cliente_id) {
      updatePayload.cliente_id = cliente_id;
    }

    const { data, error } = await supabase
      .from('taller_vehiculos')
      .update(updatePayload)
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .select('*, taller_clientes(*)')
      .single();

    if (error) throw error;
    res.json(data);
  } catch (error: any) {
    if (error.code === '23505') {
      res.status(400).json({ error: 'Esta placa ya está registrada en otro vehículo.' });
      return;
    }
    res.status(500).json({ error: error.message });
  }
};
